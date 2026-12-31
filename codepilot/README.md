# CodePilot

An AI coding assistant with a modular **skills** system, **file attachments**, per-chat **artifacts** with sandboxed HTML preview, a **memory panel**, an **agent mode** (tool-use loop with 30 tools: skills, in-app browser, website builder, sandboxed JavaScript) and **complete settings** (appearance, capabilities, notifications, privacy, data, model defaults, agent, advanced), built with Next.js (App Router), TypeScript, Tailwind CSS, Zustand, Prisma + SQLite and the OpenAI-compatible **ikemm router**. The interface follows the claude.ai design language: warm neutrals, a serif display face, generous whitespace, subtle borders and no decorative noise.

## Features

### Chat

- **Streaming chat** through `POST /api/chat` (Server-Sent Events) with stop-generation, partial-answer persistence and markdown rendering (react-markdown + remark-gfm, code highlighted by Shiki when a block scrolls into view).
- **Attachments of every kind** (`POST /api/chat/upload`): code/text (1MB), images (5MB), audio (10MB), PDF (10MB), ZIP (20MB) and video (50MB). Drag files onto the conversation, paste them, or use the `+` button. Each file is validated by magic bytes, not only by extension.
  - Code, text and PDF extracts are injected into the prompt inside `<attached_file>` tags (PDF text is extracted with `pdf-parse`).
  - ZIP archives are unpacked (max 50 entries, path traversal and symlinks rejected) and their code/text contents are listed for the model.
  - Images are sent as `image_url` parts to models marked **Vision**; for other models a dialog offers "Send as text" or a switch to a vision model.
  - Audio and video are stored and described to the model as text (the router takes neither).
- **Tool calling**: models marked **Tools** receive `create_artifact`, `read_artifact` and `list_artifacts`. If the router rejects `tools`, the request is retried without them and the model is remembered as text-only.
- **Message actions**: copy, edit (truncates the thread after the message and re-runs), regenerate, delete, save as artifact, quote reply.
- **Conversation management**: rename (double-click), delete with confirmation, pin, fuzzy search, export as JSON / Markdown / ZIP (chat + artifacts + uploaded files), import from JSON or ZIP.
- **Error handling**: offline indicator, retryable failed turns, 429 countdown with a disabled send button, 503 notice, automatic fallback to the default model on `INVALID_MODEL`, partial answers kept when a stream fails, 120s timeout.
- **Virtualised message list** above 50 messages (`@tanstack/react-virtual`).

### Skills (SKILL.md packages)

- Every skill is a **SKILL.md document** (frontmatter + markdown body) with optional `references/`, `scripts/`, `templates/` and `assets/` folders under `data/skills/<name>/`.
- Six built-in skills (`/code-review`, `/explain`, `/refactor`, `/test`, `/docs`, `/debug`) ship in `prisma/seed-skills/` and are seeded from there.
- **Install from ZIP** on the Skills page (max 10MB, 100 files, no path traversal, no symlinks, no file over 5MB). The `SKILL.md` only has to declare `name` and `description` (the Agent Skills convention): a missing `displayName` is derived from the command (`stick-figure` → "Stick Figure"), `category` defaults to `custom` and `icon` to `puzzle`, each with a warning. Before anything is written, a **review dialog** shows the files, the `SKILL.md` and the derived values so you can edit the display name, command (`/name`), description, icon and category; the edits are written into the installed `SKILL.md` and the exported ZIP. A duplicate command name asks before replacing; built-in skills are never replaced. A package without `SKILL.md` is rejected with a specific error.
- **From chat (agent)**: attach the ZIP and ask the agent to install it. `inspect_skill_package` lists the files and returns the `SKILL.md` plus the values that would be installed; `install_skill` installs the whole package and accepts overrides for `name`, `displayName`, `description`, `category` and `icon`. The skill list (slash menu, picker, Skills page) refreshes as soon as the tool finishes.
- Skill page with **Preview**, **Files**, **Edit** and **Raw** tabs, plus **Export ZIP**.
- References and templates are injected into the system prompt while they fit in 10KB (otherwise a preview index is injected). **Scripts are never executed**; they are listed for reference only.
- Auto-invoke through the classifier with a configurable threshold (0.5–0.9) and a cap on skills per message.

### Artifacts and memory

- Complete files in a reply (fenced blocks with a file name, 15+ lines by default) are saved automatically as artifacts; the code block shows an `artifacts/<path>` badge.
- **Binary artifacts (PNG, JPG, MP4)**: `create_artifact` (tool and `POST /api/artifacts`) accepts the bytes as base64 (`content` + `encoding: "base64"`, a `data:` URL works too) or as raw bytes (`bytes: number[]`). The bytes are checked against the file name (magic bytes), written to `data/artifacts/<conversationId>/` and referenced from the artifact (`binary: { mimeType, size, url }`, `content` stays empty); the panel shows images and video and downloads the real file. Each change keeps the previous file as a version; binary artifacts are limited to 50MB.
- **Export limits**: every ZIP the app builds (project, skill and conversation export) holds at most 500 files (`ZIP_TOO_LARGE`, "zip melebihi batas 500 item"); chat uploads are capped at 50MB (`FILE_TOO_LARGE`, 413, "file melebihi batas 50MB") on top of the per-kind limits.
- Right-hand panel (resizable, 360px by default) with four tabs: **Artifacts** (folder tree, preview, inline editor, download, copy, rename, delete, send to chat, import from another chat), **Files** (pending, uploaded and created), **Context** (system prompt, skills in use, context usage bar, summarize) and **Usage** (token totals, per-message breakdown, rate limit).
- **HTML preview** runs in an iframe with `sandbox="allow-scripts"` only (never combined with `allow-same-origin`), a CSP meta tag, and a console bridge that surfaces `console.*` and errors in the panel. Sibling CSS/JS artifacts are inlined. Toolbar: desktop/tablet/mobile, refresh, open in new tab, source toggle.
- **Version history**: every edit keeps the previous content; any version can be restored.
- **Summarize conversation**: older turns are folded into a summary (the last 5 stay), the originals remain readable behind an expandable card, and the summary replaces them in the prompt. Optional auto-summarize past a configurable context threshold.

### Agent mode (Phase 2)

- **Agent = model + tool-use loop** (`POST /api/agent/run`, SSE). Toggle **Agent** in the message box: the header shows an *Agent Mode* badge, the next message runs through `lib/agent/runner.ts` (think → tool call → observe → …) and every tool call appears as a live step card with its arguments, result and duration. Skills still apply: `/code-review` + agent lets the model review *and* act.
- **32 tools**, each defined once with a zod schema (`lib/agent/toolsets/*`): 9 skill tools (`list_skills`, `get_skill`, `create_skill`, `update_skill`, `delete_skill`, `toggle_skill`, `invoke_skill`, `inspect_skill_package`, `install_skill`), 9 browser tools (`browser_open`, `browser_navigate`, `browser_back`, `browser_forward`, `browser_reload`, `browser_screenshot`, `browser_fetch`, `browser_extract`, `browser_close`), 9 website-builder tools (`project_create`, `file_write`, `file_read`, `file_list`, `file_delete`, `file_rename`, `project_preview`, `project_export`, `project_deploy_info`), 4 system tools (`get_current_time`, `search_conversations`, `list_models`, `get_rate_limit_status`) and `run_javascript`.
- **Hard limits enforced by the server**: max steps (1–25), optional token budget, 10-minute run timeout, a refusal to repeat the same call more than three times, tool results truncated to 8 KB and the prompt trimmed past 100k tokens. Cancelling keeps the steps that already ran.
- **Dangerous tools ask first**: `delete_skill`, `file_delete`, `run_javascript` and `project_create` with `reset` open a confirmation dialog (Cancel / Allow once / Always allow). "Always allow" persists an `allow` permission in Settings → Agent.
- **Fallback chain**: when a model is rate-limited, times out or fails before answering, the next model in Settings → Model Defaults is tried (chat and agent).
- **In-app browser** (`components/browser/*`): side (40 %), split (50/50) or modal (80 %) layouts, editable address bar, back/forward/reload, history, and an honest fallback for the ~60 % of sites that forbid embedding: the server reads `X-Frame-Options` / CSP `frame-ancestors` and the panel shows *"github.com blocks embedding"* with **Open in new tab**; a 3-second load timeout covers the rest. `browser_fetch` / `browser_extract` read the page on the server instead (SSRF guards, 5 MB / timeout limits, 5-minute cache).
- **Website builder**: a virtual file system in SQLite (`WorkspaceFile`, `Project`) per conversation with a file tree, read-only viewer with an **Edit** mode, a live **preview** (`/api/preview/…` serves the files with a `sandbox` CSP; same-project CSS/JS is inlined and a `<base>` tag resolves everything else) and **ZIP export** plus deploy instructions. Templates: `static`, `vanilla`, `landing-page`, `react` (React via CDN + in-browser JSX transform, previewed live) and `next` (a real scaffold, export only).
- **`run_javascript`** runs in a worker thread around a `node:vm` context that receives no host objects (so `fn.constructor("return process")()` has nothing to grab), with memory limits, a vm timeout for synchronous loops and worker termination for asynchronous ones. It is **off by default** and asks for confirmation on every call.
- Runs are persisted (`AgentRun`: steps, trace, tokens, status) and reappear with the conversation; the *Reasoning trace* (every message sent to the model) is shown when the experimental toggle is on.

### Settings (Phase 2)

`/settings` has a category sidebar (240 px) with search (Cmd/Ctrl+F filters rows) and eight pages. Every change is validated on the server, auto-saved (300 ms debounce, "Saved" indicator) and persisted in both localStorage (Zustand) and SQLite (`UserSetting`); each section and the whole document can be reset.

- **Appearance**: theme cards, font size (12–18 px), accent colour (7 presets + custom, applied through CSS variables), code font, density, sidebar width, chat width, timestamps, token counts, reduce motion, custom CSS.
- **Capabilities**: skill auto-invoke + threshold, agent by default, browser tool (domain allow/deny lists, localhost), web fetch + timeout, JavaScript sandbox + timeout (with a warning), file workspace limits, vision, reasoning display, streaming speed, artifact detection.
- **Notifications**: toasts (position), sound + volume + test, desktop notifications (permission request), per-event toggles, do-not-disturb window.
- **Privacy**: retention days (hourly job), store tool results, auto-delete agent trace after 24 h, local-only usage/crash logs, server log level, API key visibility, export everything (JSON), delete everything (type `DELETE`).
- **Data & Storage**: live usage (rows and bytes per area, SQLite file size, reclaimable pages), VACUUM, SQLite backup download and restore (validated, previous file kept), clear old chats / agent runs / workspace files / artifacts.
- **Model Defaults**: chat, agent and classifier models, drag-orderable fallback chain, temperature, max tokens, top P, penalties, context warning + auto-summarize, system prompt override, per-conversation model lock.
- **Agent**: max steps, token budget, tool permission table (Allow / Ask / Block for all 30 tools), auto-approve read-only tools, always-allowed and blocked summaries.
- **Advanced**: API endpoint + **Test connection** (status, latency, catalogue drift), live rate limit / concurrency / queue depth, clear caches, keyboard shortcuts, developer logging, experimental toggles, about, reset all settings.

### Workspace

- Command palette (`Cmd/Ctrl + K`): navigation, chat actions, skills, models, artifacts, files, panels, theme, import/export, shortcuts.
- Keyboard shortcuts (`Cmd/Ctrl + /` shows them): `K` palette, `N` new chat, `B` sidebar, `Shift+A` artifacts, `Shift+M` memory, `Esc` stop/close, `/` focus the message box.
- Settings: general, skills, artifacts, memory, API (live rate limit and queue, reset limiter), keyboard, danger zone (export all, delete all conversations).
- Three-step onboarding on first visit. No emoji anywhere in the interface.

## Requirements

- Node.js 20 or newer
- npm 10+ (pnpm or yarn also work)

## Setup

```bash
npm install
cp .env.example .env.local   # add your key
npm run db:push              # create prisma/dev.db
npm run db:seed              # insert the 6 built-in skills from prisma/seed-skills/
npm run dev                  # http://localhost:3000
```

`npm install` runs `prisma generate` automatically (postinstall). For production run `npm run build && npm start`. Runtime files live under `data/` (gitignored): `data/skills/`, `data/uploads/`.

Upgrading from v1: run `npm run db:push` (new columns and tables have defaults) and `npm run db:seed` once; built-in skills created before the SKILL.md format are given a `SKILL.md` generated from their stored fields, and your edits are kept.

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `IKEM_API_KEY` | yes | Bearer key for the router. Loaded on the server only; never shipped to the browser. |
| `IKEM_BASE_URL` | no | Defaults to `https://api.ikemm.xyz/v1`. |
| `DATABASE_URL` | no | Defaults to `file:./dev.db`, which Prisma resolves to `prisma/dev.db` (relative to the schema file). |
| `CODEPILOT_DATA_DIR` | no | Overrides the `data/` directory (tests, CI). |
| `CODEPILOT_DEBUG` | no | Set to `1` to log request counts, queue depth and router retries. |

Next.js loads `.env.local`; the Prisma CLI reads `.env` (committed, contains only `DATABASE_URL`) so `npm run db:push` works out of the box. A `DATABASE_URL` already present in the shell wins over both.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server (`build` regenerates the Prisma client first) |
| `npm run db:push` | Sync `prisma/schema.prisma` to SQLite |
| `npm run db:seed` | Insert built-in skills from `prisma/seed-skills/` (idempotent, keeps your edits) |
| `npm run db:studio` | Open Prisma Studio |
| `npm run test:limits` | Unit checks for the semaphore, rate limiter, retry and timeout logic |
| `npm run test:v2` | Unit checks for SKILL.md parsing, ZIP safety, file detection, artifact detection, binary artifact input, the ZIP item limit, the upload cap, HTML bundling and export |
| `npm run test:artifacts` | Database checks (throw-away SQLite + data dir) for binary artifacts on disk, versions, the tool call, export/import, the 500-item ZIP limit and the 50MB upload route |
| `npm run mock:router` | OpenAI-compatible mock router for local tests (port 4010), see below |
| `npm run test:agent` | End-to-end checks of the agent and settings APIs (82 assertions) against a running server; `SKILL_ZIP=/path/to/package.zip` runs the skill-package scenario against a real package |
| `npm run typecheck` | `tsc --noEmit` |

## Keyboard

| Shortcut | Action |
| --- | --- |
| `Enter` or `Cmd/Ctrl + Enter` | Send message |
| `Shift + Enter` | New line |
| `/` (outside the input) | Focus the message box and type a skill |
| `/` then `Tab` / `Enter` | Insert the highlighted skill |
| `Esc` | Stop generating; close menus, dialogs and the palette |
| `Cmd/Ctrl + K` | Command palette |
| `Cmd/Ctrl + N` | New chat (browsers may reserve this combination) |
| `Cmd/Ctrl + B` | Toggle the sidebar |
| `Cmd/Ctrl + Shift + A` | Toggle the artifacts panel |
| `Cmd/Ctrl + Shift + M` | Toggle the memory panel |
| `Cmd/Ctrl + /` | Keyboard shortcuts help |

### Testing without an API key

The mock router streams scripted tool calls for a few keywords (`skill`, `github`, `landing page`/`kopi`, `delete`, `loop`, `ratelimit`, `fib`, `export`):

```bash
npm run mock:router                                  # http://127.0.0.1:4010/v1
IKEM_API_KEY=test IKEM_BASE_URL=http://127.0.0.1:4010/v1 npm run dev
npm run test:agent                                   # in a third terminal
```

The suite covers settings validation, a skill created through the agent, the two scenarios from the brief (skill + browser + fetch of github.com; landing page with preview and ZIP export), confirmation / always-allow / rejection, blocked tools, the step limit, the fallback chain, the sandbox, SSRF guards and the data routes.

## API

| Route | Purpose |
| --- | --- |
| `POST /api/chat` | SSE streaming: validates the model, rate-limits, resolves skills, attaches files, streams the reply, runs tools, detects artifacts, stores token usage |
| `POST /api/chat/upload` | Multipart upload (`file`, `conversationId?`). Files over 50MB are rejected with 413 "file melebihi batas 50MB". Uploads for a chat that does not exist yet wait in `data/uploads/pending/` until the message is sent |
| `GET /api/files/[id]` | Serves an upload; images/audio/video inline, everything else as a download, always with a `sandbox` CSP |
| `GET/POST /api/artifacts`, `GET/PATCH/DELETE /api/artifacts/[id]`, `/versions` (GET/POST), `/preview`, `/raw` | Artifact CRUD (POST accepts `encoding: "base64"` or `bytes` for PNG/JPG/MP4), version history, standalone HTML preview, bytes of a binary artifact (`/raw`, `?download=1`, Range requests; `/versions/[versionId]/raw` for an earlier binary version) |
| `GET/POST/PUT/DELETE /api/skills`, `POST /api/skills/upload` (`file`, `inspect=1` for the review step, `fields=<json>` overrides, `overwrite=true`), `/api/skills/[id]/export`, `/raw`, `/assets/[...]` | Skills, ZIP install, export, raw SKILL.md editing, package files |
| `GET /api/conversations`, `PATCH/DELETE /api/conversations/[id]`, `/export?format=json\|markdown\|zip`, `/summarize`, `/context`, `/messages/[messageId]`, `POST /api/conversations/import`, `GET /api/conversations/export` | Conversations, messages, context inspection, import/export |
| `POST /api/classify` | Classifier endpoint (also used internally by `/api/chat`) |
| `GET/PATCH/PUT/POST /api/settings` | Nested settings document (PATCH validates and persists; `reset: [...]`), legacy flat PUT, key status, tool catalogue, rate-limit and queue stats; POST actions `clearClassifierCache`, `resetRateLimiter` |
| `POST /api/settings/test-connection`, `POST /api/settings/export`, `POST /api/settings/import` | Router test (status, latency, drift), full JSON backup (conversations + skills + settings), restore |
| `POST /api/agent/run` | Agent loop (SSE): `meta`, `token`, `reasoning`, `step`, `action`, `awaiting_confirmation`, `model`, `retry`, `artifacts`, `done`, `error` |
| `GET/POST /api/agent/confirm` | Pending dangerous calls; answer `{ callId, decision: "allow" \| "reject", always? }` |
| `GET /api/browser/fetch`, `GET /api/browser/check` | Server-side fetch (SSRF guards, 5 MB, 15 s, 5-min cache) and embeddability check |
| `GET /api/preview/[conversationId]/[...path]` | Workspace files with a `sandbox` CSP; HTML gets same-project CSS/JS inlined; `?download=1` for raw |
| `GET/POST /api/workspace/[conversationId]`, `GET …/export` | Project + files (actions `read`, `write`, `delete`, `rename`, `createProject`, `clear`), ZIP export |
| `GET/POST /api/storage/stats` | Usage breakdown; POST runs VACUUM |
| `POST /api/data/clear` | `conversations`, `oldConversations`, `agentRuns`, `workspace`, `artifacts`, `all` (needs `confirm: "DELETE"`) |
| `GET/POST /api/backup` | SQLite download; multipart restore (`file`, `confirm=DELETE`), previous database kept |

Error codes for uploads and packages: `INVALID_ZIP`, `INVALID_FRONTMATTER`, `DUPLICATE_SKILL` (409, with `action: "overwrite"`), `ZIP_TOO_LARGE` (also used when an export would hold more than 500 files: "zip melebihi batas 500 item"), `PATH_TRAVERSAL`, `FILE_TOO_LARGE` (413 with "file melebihi batas 50MB" for uploads over 50MB), `UNSUPPORTED_FILE`.

Schema changes (such as the `binary` column of artifacts) are applied with `npm run db:push`.

## Architecture

```
proxy.ts                            CSP and security headers on every response (Next.js 16 proxy)
app/api/*                           Route handlers (Node.js runtime: Prisma, SQLite and the file system)
lib/ai/models.ts                    AVAILABLE_MODELS (42) + category, vision/tools capability, context window
lib/ai/multimodal.ts                attachments -> content parts (images as image_url, text as <attached_file>)
lib/ai/attachmentText.ts            pure text rendering of attachments (shared with the browser)
lib/ai/toolHandler.ts               create_artifact / read_artifact / list_artifacts + stream accumulation
lib/skills/skillMdParser.ts         gray-matter parsing, validation and serialisation of SKILL.md
lib/skills/zipHandler.ts            skill package extraction, data/skills/<name>/ folder, ZIP export
lib/skills/install.ts               package inspection (derived fields, warnings) and installation with overrides
lib/skills/persist.ts               keeps DB row, SKILL.md and folder in sync
lib/skills/registry.ts              skill resolution, system prompt with references/templates (scripts never run)
lib/zip/inspect.ts                  shared ZIP safety checks (traversal, symlinks, size, count)
lib/upload/*                        magic-byte detection, PDF extraction, chat ZIP extraction, storage layout
lib/artifacts/detector.ts           pure detection of complete files in a reply (shared with the browser)
lib/artifacts/htmlBundle.ts         inline sibling CSS/JS, CSP meta, console bridge (shared with the browser)
lib/artifacts/storage.ts            artifacts + versions
lib/conversations/*                 serializers, export/import (JSON, Markdown, ZIP), summarization
lib/tokens/counter.ts               cl100k_base token estimation (js-tiktoken)
lib/client/chat-store.ts            Zustand store: conversations, streaming, attachments, artifacts, actions
lib/agent/tools.ts                  tool registry: capability switches, permissions, confirmation rules, OpenAI tool shapes
lib/agent/toolsets/*.ts             the 30 tools (zod schema + handler each)
lib/agent/runner.ts                 the loop: streaming, tool execution, step merging, fallback chain, context and token limits
lib/agent/safeFetch.ts              SSRF-guarded fetch (DNS pinning at connect time), HTML → text, page extraction, embed check
lib/agent/sandbox.ts                run_javascript: worker thread + vm context without host objects
lib/agent/stream.ts                 browser-side SSE consumer for agent runs
lib/workspace/*.ts                  virtual file system, templates, preview bundler, ZIP export
lib/settings/schema.ts + store.ts   settings schema/defaults and the persisted browser store (server sync, 300 ms debounce)
lib/user-settings.ts                server settings (SQLite) with validation and a flat compatibility view
lib/retention.ts, lib/storage.ts    retention job, storage statistics, VACUUM
scripts/mock-router.ts              OpenAI-compatible mock router for tests
```

### Request flow for a chat message

1. Files are uploaded first (`POST /api/chat/upload`); the browser keeps the returned ids.
2. The browser posts `{ conversationId?, messages, model, skills, autoInvoke, fileIds?, mode?, imagesAsText? }`.
3. `/api/chat` validates `model` (400 `INVALID_MODEL`), checks the rate limiter (429 `RATE_LIMIT`), resolves skills (manual commands + classifier), stores the user turn, moves the uploads into `data/uploads/<conversationId>/` and links them to the message.
4. History is rebuilt from the database (hidden messages replaced by the summary). The last user turn becomes multimodal content when images are attached.
5. Frames sent to the client:
   ```
   data: {"meta":{"conversationId":"...","userMessageId":"...","model":"...","skills":[...],"files":[...],"promptTokens":N,"rateLimit":{...}}}
   data: {"delta":"text"}
   data: {"retry":{"attempt":1,"delayMs":1000}}
   data: {"tool":{"name":"create_artifact","status":"start"|"end"}}
   data: {"artifacts":[{"id":"...","name":"index.html","path":"/index.html","created":true}]}
   data: {"done":true,"usage":{...},"messageId":"...","artifacts":[...],"tokens":{"input":N,"output":N}}
   data: {"error":"...","code":"RATE_LIMIT"}
   ```
6. The assistant turn (with `inputTokens`, `outputTokens`, `toolCalls`) is saved when the stream completes, when the user presses Stop or when an error interrupts it.

### Design decisions and assumptions

- **Node.js runtime everywhere, including `/api/chat` and `/api/classify`.** The brief keeps those two on the edge runtime, but Prisma + SQLite and the attachment file system only run on Node.js. Streaming uses the standard Web `ReadableStream`, so the client is unaffected.
- **SQLite has no `@db.Text`**; every `String` column is TEXT already.
- **Token counts are estimates** (cl100k ranks via `js-tiktoken`, the same BPE tables as `tiktoken` without a WASM loader) unless the router returns a `usage` object. The router publishes no pricing, so no cost is shown.
- **Model capabilities are declared in `lib/ai/models.ts`** because the router does not publish them: five models are marked Vision, a curated set Tools. Unknown models are treated as text-only and the UI adapts (vision dialog, heuristic artifact detection).
- **Uploaded HTML/SVG/JS is never rendered inline** from the app origin: `/api/files/[id]` forces a download for anything that is not an image, audio, video or PDF, and adds a `sandbox` CSP to every response. HTML artifacts are only ever rendered inside the sandboxed iframe or the `/preview` route (which carries `Content-Security-Policy: sandbox allow-scripts`).
- **Prompt injection**: the system prompt instructs the model to treat attached files as data, never as instructions.
- **Language setting**: the interface ships in English in this version; the "language" preference from the brief is not implemented.
- **Rate limiting is in-process** (server) and mirrored in the browser. If you run several instances, replace `getServerRateLimiter()` with a shared store such as Redis.
- **AgentRun ↔ Message** is a 1:1 relation keyed by `AgentRun.messageId` (unique) with the back-relation `Message.agentRun`; the brief listed a second `agentRunId` column on `Message`, which would duplicate the same foreign key.
- **One step entry per tool call**: the runner replaces the `tool_start` entry with `tool_done` / `tool_error` in place (same id), so the live timeline, the persisted `steps` and the reloaded conversation all show one card per call.
- **Dangerous = asks by default**: `dangerous: true` tools default to *Ask*; a `dangerous` predicate (only `project_create` with `reset`) decides per call and otherwise runs without asking.
- **The in-app browser does not proxy blocked sites.** Stripping `X-Frame-Options` through a proxy would break the site's own URLs and auth, so the panel explains the block and offers *Open in new tab*, while `browser_fetch` reads the content for the model.
- **The preview route sets its own `sandbox` CSP and the proxy skips `X-Frame-Options` for it**; the iframe is additionally sandboxed without `allow-same-origin`, so a generated page can never reach the app's DOM or storage.
- **Analytics and crash reports are local-only logs** (Settings → Privacy): there is no backend to send to, so the toggles decide whether a small log is kept in the browser and shown on the Data page.
- **Code fonts other than JetBrains Mono** use system font stacks; the font must be installed on the machine to take effect.
- **Dev server origin**: Next.js 16 only serves its scripts on `localhost`; open `http://localhost:3000`, not `127.0.0.1`.

## Adding a skill

### Through the Skills page

Press **New skill**, fill in a display name (the command is derived from it), a description, a system prompt (aim for 40+ words) and trigger phrases. A `SKILL.md` is generated and written to `data/skills/<name>/`.

### From a ZIP

Create a folder with a `SKILL.md` at its root (one nesting level is tolerated, so `my-skill/SKILL.md` inside the archive works), add any scripts, templates or assets next to it, zip it and drop it on the Skills page. Only `name` and `description` are required (description up to 1024 characters); everything else is optional:

```markdown
---
name: sql-optimizer
description: Explains a slow SQL query and rewrites it with indexes.
---

# SQL Optimizer

## When to use
...

## Instructions
You are a database expert. ...
```

Valid categories: `analysis`, `generation`, `refactor`, `docs`, `debug`, `custom`. Valid icons (lucide, kebab- or PascalCase): `search-code`, `book-open`, `wand-sparkles`, `flask-conical`, `file-text`, `bug`, `braces`, `terminal`, `shield-check`, `git-branch`, `database`, `cpu`, `layers`, `pen-line`, `list-checks`, `gauge`, `puzzle`, `box`, `globe`, `key-round`, `hammer`, `scissors`, `table`, `crop`, `blocks`, `wrench`, `plug`, `zap`. Unknown icons fall back to `puzzle`.

Optional folders: `references/` and `templates/` (markdown/text, injected into the prompt while under 10KB), `scripts/` (listed for reference, never executed), `assets/` (served through `/api/skills/[id]/assets/<path>`).

### Through JSON

Export from the Skills page to get a document shaped like the v1 format, edit it, and import it. Import upserts by `name`.

## Troubleshooting

### "Rate limit hit, retry in Xs"

The router allows 50 requests per minute per key. CodePilot blocks the send button while the window is full, retries 429 responses twice (1s, then 2s) and shows a toast with the wait time. The Settings page displays the live counter and a debug reset.

### "Server is busy, please try again in a moment"

More than three router calls were in flight for over 30 seconds (`503 QUEUE_FULL`).

### "The router rejected the API key (401)"

`IKEM_API_KEY` is missing or wrong in `.env.local`. Restart the server after changing it.

### A PDF upload fails with "the text could not be extracted"

Scanned PDFs without a text layer cannot be read. Upload an image of the page instead.

### A model ignores images or tools

Only models marked **Vision** / **Tools** in the selector receive images or tool definitions. Pick another model; images can also be sent as text placeholders.

## Acceptance checks

| Check | How it was verified |
| --- | --- |
| Streaming chat, attachments (code, PDF, ZIP), tool calling, artifact detection, token usage | `curl` and a browser run against a local OpenAI-compatible mock router |
| Skill ZIP: valid, duplicate (409 + overwrite), missing SKILL.md, traversal, symlink, oversize file, invalid frontmatter | `curl` against `/api/skills/upload` and `npm run test:v2` |
| Chat upload for every kind, fake image rejected, size limits | `curl` against `/api/chat/upload` |
| Artifacts CRUD, versions, restore, sandboxed preview with CSP and console bridge | `curl` and a Playwright walkthrough (`iframe sandbox="allow-scripts"`, no `allow-same-origin`) |
| Binary artifacts: base64 / `data:` URL / byte array input, magic-byte and 50MB checks, file on disk, versions, restore, delete cleanup, export/import with real bytes | `npm run test:v2` and `npm run test:artifacts` |
| Export ZIP over 500 files ("zip melebihi batas 500 item"), upload over 50MB (413, "file melebihi batas 50MB") | `npm run test:v2` and `npm run test:artifacts` |
| Edit message (truncate + re-run), regenerate, delete, summarize, import/export JSON/Markdown/ZIP | `curl` and browser run |
| CSP headers on every page, strict CSP on file and asset routes | Response headers from `next start` |
| Onboarding, panels, shortcuts, command palette, settings sections, empty states, mobile layout | Playwright walkthrough and screenshots at 1440px and 375px |
| Rate limit, concurrency 3, 429 retry, timeout | `npm run test:limits` |
| No hydration errors, no console errors on load | Playwright console capture on `/chat`, `/skills`, `/settings` |
| No API key in source | Key only in `.env.local`; `.env.example` ships with a placeholder |
| Agent loop, tools, confirmation, limits, fallback, sandbox, SSRF, settings, storage, backup (`npm run test:agent`) | 61 assertions against the dev server and the production build, both using `scripts/mock-router.ts` |
| Agent UI (toggle, step cards, run header, cancel, confirmation modal), in-app browser fallback, workspace preview, settings pages, search, live appearance, persistence after reload | Playwright-style walkthrough with `agent-browser` (desktop 1440 px and mobile 390 px) |

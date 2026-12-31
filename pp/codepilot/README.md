# CodePilot

An AI coding assistant with a modular **skills** system, **file attachments**, per-chat **artifacts** with sandboxed HTML preview, and a **memory panel**, built with Next.js (App Router), TypeScript, Tailwind CSS, Zustand, Prisma + SQLite and the OpenAI-compatible **ikemm router**. The interface follows the claude.ai design language: warm neutrals, a serif display face, generous whitespace, subtle borders and no decorative noise.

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
- **Install from ZIP** on the Skills page (max 10MB, 100 files, no path traversal, no symlinks, no file over 5MB). A package without `SKILL.md`, or with missing frontmatter fields, is rejected with a specific error; a duplicate name offers *overwrite* or *keep*.
- Skill page with **Preview**, **Files**, **Edit** and **Raw** tabs, plus **Export ZIP**.
- References and templates are injected into the system prompt while they fit in 10KB (otherwise a preview index is injected). **Scripts are never executed**; they are listed for reference only.
- Auto-invoke through the classifier with a configurable threshold (0.5–0.9) and a cap on skills per message.

### Artifacts and memory

- Complete files in a reply (fenced blocks with a file name, 15+ lines by default) are saved automatically as artifacts; the code block shows an `artifacts/<path>` badge.
- Right-hand panel (resizable, 360px by default) with four tabs: **Artifacts** (folder tree, preview, inline editor, download, copy, rename, delete, send to chat, import from another chat), **Files** (pending, uploaded and created), **Context** (system prompt, skills in use, context usage bar, summarize) and **Usage** (token totals, per-message breakdown, rate limit).
- **HTML preview** runs in an iframe with `sandbox="allow-scripts"` only (never combined with `allow-same-origin`), a CSP meta tag, and a console bridge that surfaces `console.*` and errors in the panel. Sibling CSS/JS artifacts are inlined. Toolbar: desktop/tablet/mobile, refresh, open in new tab, source toggle.
- **Version history**: every edit keeps the previous content; any version can be restored.
- **Summarize conversation**: older turns are folded into a summary (the last 5 stay), the originals remain readable behind an expandable card, and the summary replaces them in the prompt. Optional auto-summarize past a configurable context threshold.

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
| `npm run test:v2` | Unit checks for SKILL.md parsing, ZIP safety, file detection, artifact detection, HTML bundling and export |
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

## API

| Route | Purpose |
| --- | --- |
| `POST /api/chat` | SSE streaming: validates the model, rate-limits, resolves skills, attaches files, streams the reply, runs tools, detects artifacts, stores token usage |
| `POST /api/chat/upload` | Multipart upload (`file`, `conversationId?`). Uploads for a chat that does not exist yet wait in `data/uploads/pending/` until the message is sent |
| `GET /api/files/[id]` | Serves an upload; images/audio/video inline, everything else as a download, always with a `sandbox` CSP |
| `GET/POST /api/artifacts`, `/api/artifacts/[id]` (PATCH/DELETE), `/versions`, `/preview` | Artifact CRUD, version history, standalone HTML preview |
| `GET/POST/PUT/DELETE /api/skills`, `POST /api/skills/upload`, `/api/skills/[id]/export`, `/raw`, `/assets/[...]` | Skills, ZIP install, export, raw SKILL.md editing, package files |
| `GET /api/conversations`, `PATCH/DELETE /api/conversations/[id]`, `/export?format=json\|markdown\|zip`, `/summarize`, `/context`, `/messages/[messageId]`, `POST /api/conversations/import`, `GET /api/conversations/export` | Conversations, messages, context inspection, import/export |
| `POST /api/classify` | Classifier endpoint (also used internally by `/api/chat`) |
| `GET/PUT /api/settings` | Settings, key status, rate-limit and queue stats |

Error codes for uploads and packages: `INVALID_ZIP`, `INVALID_FRONTMATTER`, `DUPLICATE_SKILL` (409, with `action: "overwrite"`), `ZIP_TOO_LARGE`, `PATH_TRAVERSAL`, `FILE_TOO_LARGE`, `UNSUPPORTED_FILE`.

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

## Adding a skill

### Through the Skills page

Press **New skill**, fill in a display name (the command is derived from it), a description, a system prompt (aim for 40+ words) and trigger phrases. A `SKILL.md` is generated and written to `data/skills/<name>/`.

### From a ZIP

Create a folder with a `SKILL.md` at its root (one nesting level is tolerated), zip it and drop it on the Skills page:

```markdown
---
name: sql-optimizer
displayName: SQL Optimizer
description: Explains a slow SQL query and rewrites it with indexes.
version: 1.0.0
author: you
category: analysis
icon: database
triggers:
  - slow query
autoInvoke: true
tags:
  - sql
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
| Edit message (truncate + re-run), regenerate, delete, summarize, import/export JSON/Markdown/ZIP | `curl` and browser run |
| CSP headers on every page, strict CSP on file and asset routes | Response headers from `next start` |
| Onboarding, panels, shortcuts, command palette, settings sections, empty states, mobile layout | Playwright walkthrough and screenshots at 1440px and 375px |
| Rate limit, concurrency 3, 429 retry, timeout | `npm run test:limits` |
| No hydration errors, no console errors on load | Playwright console capture on `/chat`, `/skills`, `/settings` |
| No API key in source | Key only in `.env.local`; `.env.example` ships with a placeholder |

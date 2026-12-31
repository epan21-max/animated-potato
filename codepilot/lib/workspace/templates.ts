/**
 * Project templates for the website builder. Each template is a list of
 * { path, content } files written into the conversation workspace.
 * `static`, `vanilla` and `landing-page` preview as-is; `react` renders in the
 * browser through React UMD + Babel Standalone (JSX is inlined by the preview
 * bundler); `next` scaffolds a real Next.js project for export.
 */

export const PROJECT_TEMPLATES = ["static", "vanilla", "landing-page", "react", "next"] as const;
export type ProjectTemplate = (typeof PROJECT_TEMPLATES)[number];

export interface TemplateFile {
  path: string;
  content: string;
}

const LANDING_HTML = (name: string) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${name}</title>
  <meta name="description" content="A landing page generated with CodePilot." />
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="site-header">
    <a class="brand" href="#top">${name}</a>
    <nav aria-label="Main">
      <a href="#features">Features</a>
      <a href="#story">Story</a>
      <a href="#contact">Contact</a>
    </nav>
  </header>

  <main id="top">
    <section class="hero">
      <p class="eyebrow">Welcome</p>
      <h1>${name}</h1>
      <p class="lede">Replace this text with a one-sentence pitch that explains what you offer and why it matters.</p>
      <div class="actions">
        <a class="button primary" href="#contact">Get in touch</a>
        <a class="button" href="#features">Learn more</a>
      </div>
    </section>

    <section id="features" class="features">
      <article>
        <h2>Feature one</h2>
        <p>Describe the first thing visitors should know. Keep it to two short sentences.</p>
      </article>
      <article>
        <h2>Feature two</h2>
        <p>Describe the second thing. Concrete numbers are more convincing than adjectives.</p>
      </article>
      <article>
        <h2>Feature three</h2>
        <p>Describe the third thing, or the guarantee that sets you apart.</p>
      </article>
    </section>

    <section id="story" class="story">
      <h2>Our story</h2>
      <p>A short paragraph about how the project started and who it is for. Two paragraphs at most; the preview panel shows exactly how long this looks.</p>
    </section>
  </main>

  <footer id="contact" class="site-footer">
    <h2>Contact</h2>
    <p>Email <a href="mailto:hello@example.com">hello@example.com</a> or edit this file and make it yours.</p>
  </footer>
  <script src="script.js"></script>
</body>
</html>
`;

const LANDING_CSS = `:root {
  --ink: #1f1e1c;
  --muted: #6b6864;
  --paper: #faf9f7;
  --line: #e5e2dc;
  --accent: #c15f3c;
  --max: 960px;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  color: var(--ink);
  background: var(--paper);
  line-height: 1.6;
}
a { color: var(--accent); }
.site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 1.5rem;
  border-bottom: 1px solid var(--line);
}
.brand { font-weight: 600; text-decoration: none; color: var(--ink); }
.site-header nav { display: flex; gap: 1.25rem; }
.site-header nav a { color: var(--muted); text-decoration: none; }
.site-header nav a:hover { color: var(--ink); }
main, .site-footer { max-width: var(--max); margin: 0 auto; padding: 0 1.5rem; }
.hero { padding: 5rem 0 4rem; }
.eyebrow { text-transform: uppercase; letter-spacing: 0.12em; font-size: 0.75rem; color: var(--accent); margin: 0 0 0.5rem; }
.hero h1 { font-size: clamp(2.5rem, 6vw, 4rem); line-height: 1.05; margin: 0 0 1rem; letter-spacing: -0.02em; }
.lede { font-size: 1.25rem; color: var(--muted); max-width: 40rem; margin: 0 0 2rem; }
.actions { display: flex; gap: 0.75rem; flex-wrap: wrap; }
.button {
  display: inline-block;
  padding: 0.65rem 1.1rem;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: #fff;
  color: var(--ink);
  text-decoration: none;
  font-weight: 500;
}
.button.primary { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.features {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1.5rem;
  padding: 2rem 0 3rem;
  border-top: 1px solid var(--line);
}
.features h2, .story h2, .site-footer h2 { font-size: 1.15rem; margin: 0 0 0.5rem; }
.features p, .story p { color: var(--muted); margin: 0; }
.story { padding: 1rem 0 3rem; max-width: 42rem; }
.site-footer { padding: 2rem 1.5rem 3rem; border-top: 1px solid var(--line); margin-top: 2rem; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
`;

const LANDING_JS = `// Small progressive enhancement: highlight the section currently in view.
(function () {
  var links = Array.prototype.slice.call(document.querySelectorAll(".site-header nav a"));
  if (!("IntersectionObserver" in window) || links.length === 0) return;
  var byId = new Map(links.map(function (a) { return [a.getAttribute("href").slice(1), a]; }));
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      var link = byId.get(entry.target.id);
      if (link) link.style.color = entry.isIntersecting ? "var(--ink)" : "";
    });
  }, { rootMargin: "-40% 0px -55% 0px" });
  byId.forEach(function (_link, id) {
    var section = document.getElementById(id);
    if (section) observer.observe(section);
  });
})();
`;

const STATIC_HTML = (name: string) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${name}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <h1>${name}</h1>
  <p id="status">This page was generated by CodePilot. Edit <code>index.html</code>, <code>styles.css</code> or <code>script.js</code> and the preview updates.</p>
  <script src="script.js"></script>
</body>
</html>
`;

const STATIC_CSS = `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-content: center;
  gap: 0.5rem;
  padding: 2rem;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  color: #1f1e1c;
  background: #faf9f7;
  line-height: 1.6;
}
h1 { margin: 0; font-size: 2rem; letter-spacing: -0.02em; }
code { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 0.9em; background: #f0eee9; padding: 0.1em 0.35em; border-radius: 4px; }
`;

const STATIC_JS = `document.addEventListener("DOMContentLoaded", function () {
  var status = document.getElementById("status");
  if (status) status.insertAdjacentHTML("beforeend", " <span aria-hidden="true">Loaded at " + new Date().toLocaleTimeString() + ".</span>");
});
`;

const REACT_HTML = (name: string) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${name}</title>
  <link rel="stylesheet" href="styles.css" />
  <!-- React via CDN with in-browser JSX transform: enough for previews, no build step needed. -->
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
</head>
<body>
  <div id="root"></div>
  <script type="text/babel" data-presets="react" src="app.jsx"></script>
</body>
</html>
`;

const REACT_APP = (name: string) => `import { useState } from "react";

// The preview inlines this file into index.html; for a real build run:
//   npm create vite@latest my-app -- --template react
// and copy this component into src/App.jsx
export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main className="app">
      <h1>${name}</h1>
      <p>A React component rendered in the preview. State works: you clicked {count} {count === 1 ? "time" : "times"}.</p>
      <button onClick={() => setCount((c) => c + 1)}>Click me</button>
    </main>
  );
}
`;

const REACT_CSS = `.app { max-width: 640px; margin: 4rem auto; padding: 0 1.5rem; font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #1f1e1c; }
.app h1 { letter-spacing: -0.02em; margin: 0 0 0.5rem; }
.app button { margin-top: 1rem; padding: 0.5rem 1rem; border-radius: 8px; border: 1px solid #1f1e1c; background: #1f1e1c; color: #faf9f7; font-weight: 500; cursor: pointer; }
`;

const NEXT_FILES = (name: string): TemplateFile[] => [
  {
    path: "package.json",
    content: JSON.stringify(
      {
        name: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "codepilot-app",
        version: "0.1.0",
        private: true,
        scripts: { dev: "next dev", build: "next build", start: "next start" },
        dependencies: { next: "^15.1.0", react: "^19.0.0", "react-dom": "^19.0.0" },
      },
      null,
      2,
    ),
  },
  {
    path: "app/layout.tsx",
    content: `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "${name}" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  },
  {
    path: "app/page.tsx",
    content: `export default function Home() {
  return (
    <main style={{ maxWidth: 640, margin: "4rem auto", padding: "0 1.5rem", fontFamily: "system-ui" }}>
      <h1>${name}</h1>
      <p>Scaffolded by CodePilot. Next.js projects are exported, not previewed in-app: download the ZIP, run npm install and npm run dev.</p>
    </main>
  );
}
`,
  },
  { path: "app/globals.css", content: "body { margin: 0; background: #faf9f7; color: #1f1e1c; }\n" },
  { path: "README.md", content: `# ${name}\n\nGenerated by CodePilot (Next.js template).\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n\nOpen http://localhost:3000.\n` },
];

export function templateFiles(template: string, name: string): TemplateFile[] {
  switch (template) {
    case "react":
      return [
        { path: "index.html", content: REACT_HTML(name) },
        { path: "app.jsx", content: REACT_APP(name) },
        { path: "styles.css", content: REACT_CSS },
        { path: "README.md", content: `# ${name}\n\nReact preview (CDN + Babel Standalone). For production, move \`app.jsx\` into a Vite or Next.js project.\n` },
      ];
    case "next":
      return NEXT_FILES(name);
    case "static":
      return [
        { path: "index.html", content: STATIC_HTML(name) },
        { path: "styles.css", content: STATIC_CSS },
        { path: "script.js", content: STATIC_JS },
      ];
    case "landing-page":
    default:
      return [
        { path: "index.html", content: LANDING_HTML(name) },
        { path: "styles.css", content: LANDING_CSS },
        { path: "script.js", content: LANDING_JS },
      ];
  }
}

/** Detect the entry page of a workspace (first index.html, else the first HTML file). */
export function entryFile(files: { path: string }[]): string | null {
  return files.find((f) => f.path === "index.html")?.path ?? files.find((f) => f.path.toLowerCase().endsWith(".html"))?.path ?? null;
}

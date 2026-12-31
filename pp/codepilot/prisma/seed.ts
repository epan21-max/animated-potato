/**
 * Seeds the six built-in skills from prisma/seed-skills/<name>/SKILL.md.
 *
 * Re-running is safe: existing skills keep their edits. A built-in that predates
 * the SKILL.md format (no raw document stored) gets one generated from its
 * database fields, and every built-in folder is (re)written to data/skills/.
 *
 * Run with: pnpm db:seed
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { parseSkillMd, validateSkillMd, stringifySkillMd } from "../lib/skills/skillMdParser";

// Minimal .env loader so the script works with or without dotenv installed.
function loadEnv() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  for (const file of [".env.local", ".env", "prisma/.env"]) {
    const path = resolve(root, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]] !== undefined) continue;
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
  return root;
}

const root = loadEnv();

const prisma = new PrismaClient({
  datasources: { db: { url: process.env.DATABASE_URL ?? "file:./dev.db" } },
});

const SEED_DIR = resolve(root, "prisma/seed-skills");
const DATA_SKILLS = resolve(process.env.CODEPILOT_DATA_DIR ?? resolve(root, "data"), "skills");

interface SeedSkill {
  name: string;
  raw: string;
  files: { path: string; data: Buffer }[];
}

function loadSeedSkills(): SeedSkill[] {
  if (!existsSync(SEED_DIR)) return [];
  const out: SeedSkill[] = [];
  for (const folder of readdirSync(SEED_DIR, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!folder.isDirectory()) continue;
    const dir = resolve(SEED_DIR, folder.name);
    const mdPath = resolve(dir, "SKILL.md");
    if (!existsSync(mdPath)) {
      console.warn(`[seed] skipping ${folder.name}: no SKILL.md`);
      continue;
    }
    const files: SeedSkill["files"] = [];
    const walk = (d: string, prefix: string) => {
      for (const item of readdirSync(d, { withFileTypes: true })) {
        const full = resolve(d, item.name);
        const rel = prefix ? `${prefix}/${item.name}` : item.name;
        if (item.isDirectory()) walk(full, rel);
        else files.push({ path: rel, data: readFileSync(full) });
      }
    };
    walk(dir, "");
    out.push({ name: folder.name, raw: readFileSync(mdPath, "utf8"), files });
  }
  return out;
}

function writeFolder(name: string, files: { path: string; data: Buffer }[]) {
  const target = resolve(DATA_SKILLS, name);
  rmSync(target, { recursive: true, force: true });
  for (const f of files) {
    const dest = resolve(target, f.path);
    if (!dest.startsWith(target + "/")) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, f.data);
  }
}

function manifest(files: { path: string; data: Buffer }[]) {
  return files.map((f) => ({
    path: f.path,
    size: f.data.length,
    type: f.path.startsWith("scripts/")
      ? "script"
      : f.path.startsWith("templates/")
        ? "template"
        : f.path.startsWith("assets/")
          ? "asset"
          : /\.(md|mdx|txt)$/i.test(f.path)
            ? "markdown"
            : "other",
  }));
}

async function main() {
  const seeds = loadSeedSkills();
  let created = 0;
  let kept = 0;
  let migrated = 0;

  for (const seed of seeds) {
    const parsed = parseSkillMd(seed.raw);
    const { value, errors } = validateSkillMd(parsed.data);
    if (!value || errors) {
      console.warn(`[seed] ${seed.name}: invalid SKILL.md`, errors);
      continue;
    }
    if (value.name !== seed.name) console.warn(`[seed] ${seed.name}: frontmatter name "${value.name}" differs from the folder name`);

    const existing = await prisma.skill.findUnique({ where: { name: value.name } });
    const files = manifest(seed.files);

    if (!existing) {
      await prisma.skill.create({
        data: {
          name: value.name,
          displayName: value.displayName,
          description: value.description,
          icon: value.icon,
          category: value.category,
          enabled: true,
          autoInvoke: value.autoInvoke,
          systemPrompt: parsed.body,
          triggers: value.triggers,
          builtin: true,
          version: value.version,
          author: "builtin",
          source: "builtin",
          tags: value.tags,
          files,
          skillMdRaw: seed.raw,
        },
      });
      writeFolder(value.name, seed.files);
      created += 1;
      continue;
    }

    // Existing built-in: keep the user's edits, but make sure it has a SKILL.md document and a folder on disk.
    if (!existing.skillMdRaw) {
      const raw = stringifySkillMd(
        {
          name: existing.name,
          displayName: existing.displayName,
          description: existing.description,
          version: existing.version || "1.0.0",
          author: existing.author || "builtin",
          category: existing.category,
          icon: existing.icon,
          triggers: (existing.triggers as string[]) ?? [],
          autoInvoke: existing.autoInvoke,
          enabled: existing.enabled,
          tags: (existing.tags as string[]) ?? [],
        },
        existing.systemPrompt,
      );
      await prisma.skill.update({ where: { id: existing.id }, data: { skillMdRaw: raw, files: manifest([{ path: "SKILL.md", data: Buffer.from(raw) }]), source: existing.source === "custom" && existing.builtin ? "builtin" : existing.source } });
      writeFolder(existing.name, [{ path: "SKILL.md", data: Buffer.from(raw) }]);
      migrated += 1;
    } else {
      const onDisk = resolve(DATA_SKILLS, existing.name, "SKILL.md");
      if (!existsSync(onDisk)) writeFolder(existing.name, [{ path: "SKILL.md", data: Buffer.from(existing.skillMdRaw) }]);
      if (existing.source === "custom" && existing.builtin) {
        await prisma.skill.update({ where: { id: existing.id }, data: { source: "builtin" } });
      }
      kept += 1;
    }
  }

  const count = await prisma.skill.count();
  console.log(`Seeded ${created} built-in skill(s), ${migrated} migrated to SKILL.md, ${kept} already present. Total skills: ${count}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());


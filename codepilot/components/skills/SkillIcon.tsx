import {
  Blocks, BookOpen, Box, Braces, Bug, Cpu, Crop, Database, FileText, FlaskConical, Gauge, GitBranch, Globe, Hammer, KeyRound, Layers, ListChecks,
  PenLine, Plug, Puzzle, Scissors, SearchCode, ShieldCheck, Table, Terminal, WandSparkles, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SKILL_ICON_NAMES } from "@/lib/skills/icons";

/** Icon names are stored as strings on skills; this maps them to lucide components (stroke 1.5, never filled). */
const LUCIDE: Record<(typeof SKILL_ICON_NAMES)[number], LucideIcon> = {
  "search-code": SearchCode,
  "book-open": BookOpen,
  "wand-sparkles": WandSparkles,
  "flask-conical": FlaskConical,
  "file-text": FileText,
  bug: Bug,
  braces: Braces,
  terminal: Terminal,
  "shield-check": ShieldCheck,
  "git-branch": GitBranch,
  database: Database,
  cpu: Cpu,
  layers: Layers,
  "pen-line": PenLine,
  "list-checks": ListChecks,
  gauge: Gauge,
  puzzle: Puzzle,
  box: Box,
  globe: Globe,
  "key-round": KeyRound,
  hammer: Hammer,
  scissors: Scissors,
  table: Table,
  crop: Crop,
  blocks: Blocks,
  wrench: Wrench,
  plug: Plug,
  zap: Zap,
};

export const ICON_OPTIONS: { name: string; Icon: LucideIcon }[] = SKILL_ICON_NAMES.map((name) => ({ name, Icon: LUCIDE[name] }));

const ICON_MAP = Object.fromEntries(ICON_OPTIONS.map((o) => [o.name, o.Icon]));

export function SkillIcon({ icon, className }: { icon?: string; className?: string }) {
  const Icon = (icon && (ICON_MAP[icon] ?? ICON_MAP[icon.toLowerCase().replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()])) || Puzzle;
  return <Icon className={cn("h-4 w-4", className)} strokeWidth={1.5} aria-hidden="true" />;
}

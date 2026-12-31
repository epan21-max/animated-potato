/**
 * `defineTool` keeps every tool's zod schema, JSON Schema, handler and
 * permission metadata in one place. It lives apart from the registry so the
 * per-category toolsets can import it without a module cycle.
 */
import { z } from "zod";
import { formatZodError, zodToJsonSchema } from "@/lib/agent/schema";
import type { AgentContext, Tool, ToolParameters, ToolResult } from "@/lib/agent/types";

export interface ToolDefinition<Schema extends z.ZodObject<z.ZodRawShape>> {
  name: string;
  description: string;
  category: Tool["category"];
  parameters: Schema;
  readOnly?: boolean;
  dangerous?: boolean | ((args: z.infer<Schema>) => boolean);
  requires?: Tool["requires"];
  handler: (args: z.infer<Schema>, ctx: AgentContext) => Promise<ToolResult> | ToolResult;
}

export const ARGUMENT_ERROR_CODE = "INVALID_ARGS";

export class ToolArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolArgumentError";
  }
}

export function defineTool<Schema extends z.ZodObject<z.ZodRawShape>>(def: ToolDefinition<Schema>): Tool {
  const jsonSchema = zodToJsonSchema(def.parameters) as unknown as ToolParameters;
  return {
    name: def.name,
    description: def.description,
    parameters: jsonSchema,
    category: def.category,
    readOnly: def.readOnly === true,
    dangerous: typeof def.dangerous === "function" ? (args: Record<string, unknown>) => (def.dangerous as (a: z.infer<Schema>) => boolean)(args as z.infer<Schema>) : def.dangerous,
    requires: def.requires,
    handler: async (raw: Record<string, unknown>, ctx: AgentContext) => {
      const parsed = def.parameters.safeParse(raw ?? {});
      if (!parsed.success) {
        const message = formatZodError(parsed.error);
        ctx.log("invalid tool arguments", { tool: def.name, message });
        return { ok: false, error: `Invalid arguments for ${def.name}: ${message}`, code: ARGUMENT_ERROR_CODE };
      }
      return def.handler(parsed.data, ctx);
    },
  };
}

/** `result.ok` is false for application errors; the handler never throws for bad input. */
export function fail(error: string, extra: Record<string, unknown> = {}): ToolResult {
  return { ok: false, error, ...extra };
}

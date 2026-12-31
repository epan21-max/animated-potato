/**
 * Minimal zod -> JSON Schema (draft-07) converter for the subset used by tool
 * definitions, so each tool's arguments are described once (zod) and validated
 * and advertised from the same source.
 */
import { z } from "zod";

export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  return convert(schema);
}

function convert(schema: z.ZodTypeAny): Record<string, unknown> {
  const meta = schema.description ? { description: schema.description } : {};
  if (schema instanceof z.ZodString) {
    const checks = schema._def.checks as { kind: string; value?: unknown; regex?: RegExp; message?: string }[];
    const out: Record<string, unknown> = { type: "string", ...meta };
    for (const c of checks) {
      if (c.kind === "min") out.minLength = c.value;
      if (c.kind === "max") out.maxLength = c.value;
      if (c.kind === "regex" && c.regex) out.pattern = c.regex.source;
    }
    return out;
  }
  if (schema instanceof z.ZodNumber) {
    const checks = schema._def.checks as { kind: string; value?: unknown; inclusive?: boolean }[];
    const out: Record<string, unknown> = { type: schema._def.checks.some((c: { kind: string }) => c.kind === "int") ? "integer" : "number", ...meta };
    for (const c of checks) {
      if (c.kind === "min") out.minimum = c.value;
      if (c.kind === "max") out.maximum = c.value;
    }
    return out;
  }
  if (schema instanceof z.ZodBoolean) return { type: "boolean", ...meta };
  if (schema instanceof z.ZodEnum) return { type: "string", enum: schema._def.values, ...meta };
  if (schema instanceof z.ZodNativeEnum) return { type: "string", enum: Object.values(schema._def.values), ...meta };
  if (schema instanceof z.ZodLiteral) return { type: typeof schema._def.value === "number" ? "number" : "string", enum: [schema._def.value], ...meta };
  if (schema instanceof z.ZodUnion || schema instanceof z.ZodDiscriminatedUnion) {
    return { anyOf: (schema._def.options as z.ZodTypeAny[]).map(convert), ...meta };
  }
  if (schema instanceof z.ZodArray) return { type: "array", items: convert(schema._def.type), ...meta };
  if (schema instanceof z.ZodRecord) return { type: "object", additionalProperties: true, ...meta };
  if (schema instanceof z.ZodObject) {
    const shape = schema._def.shape() as Record<string, z.ZodTypeAny>;
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [key, value] of Object.entries(shape)) {
      const optional = value instanceof z.ZodOptional;
      const effective = optional ? value._def.innerType : value;
      properties[key] = convert(effective);
      if (effective instanceof z.ZodDefault) properties[key] = { ...convert(effective._def.innerType), default: effective._def.defaultValue() };
      if (!optional && !(effective instanceof z.ZodDefault)) required.push(key);
    }
    return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false, ...meta };
  }
  if (schema instanceof z.ZodOptional) return convert(schema.unwrap());
  if (schema instanceof z.ZodNullable) return convert(schema.unwrap());
  if (schema instanceof z.ZodDefault) return convert(schema.removeDefault());
  return { type: "string", ...meta };
}

/** Human-readable validation error for the model ("displayName: String must contain at least 2 character(s)"). */
export function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`).join("; ");
}

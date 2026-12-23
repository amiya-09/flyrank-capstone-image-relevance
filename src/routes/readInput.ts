// Checks what the caller sent before a service sees it. Bad input always becomes a 400.
import type { Request } from "express";
import { z } from "zod";
import { HttpError } from "../lib/httpError.js";
import { listQuerySchema } from "../schemas/api.schema.js";

const idSchema = z.uuid();

export function readId(value: string, what: "post" | "image" | "decision"): string {
  const id = idSchema.safeParse(value);
  if (id.success) return id.data;
  throw new HttpError(400, "INVALID_ID", `The ${what} id is not valid. It should be a UUID`);
}

export function readBody<T>(req: Request, schema: z.ZodType<T>): T {
  // Without a JSON body there is nothing to read, so every field counts as missing.
  return read(schema, req.body ?? {}, "The request body is not valid");
}

export function readLimit(req: Request): number {
  return read(listQuerySchema, req.query, "The address has a setting that is not valid").limit;
}

function read<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  // The field and the rule, never the value: it could be a password.
  const details = result.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message }));
  throw new HttpError(400, "INVALID_INPUT", message, details);
}

import { z } from "zod";
import { validationError } from "@abuja/shared";

/** Parse with zod and convert failures into the shared ValidationError. */
export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationError("Request validation failed", result.error.flatten());
  }
  return result.data;
}

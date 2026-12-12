import type { ZodType } from 'zod';
import { ValidationError } from './errors.js';

export function validate<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);

  if (!result.success) {
    const messages = result.error.issues
      .map((e) => `${e.path.join('.')}: ${e.message}`)
      .join('; ');

    throw new ValidationError(`Validation failed: ${messages}`);
  }

  return result.data;
}

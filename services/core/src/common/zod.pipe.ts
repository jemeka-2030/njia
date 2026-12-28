import { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { ZodType } from 'zod';
import { badRequest } from './errors.js';

/** Validates and transforms request bodies/pipes against a zod schema. */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown, _metadata: ArgumentMetadata) {
    // An absent body is an empty one, so optional-only schemas accept `POST /x` with no payload.
    // An absent body is fine for schemas with defaults; object schemas then parse as an empty object.
    const parsed = value === undefined && !this.schema.safeParse(undefined).success ? this.schema.safeParse({}) : this.schema.safeParse(value);
    if (!parsed.success) {
      throw badRequest(
        'VALIDATION',
        parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
        parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    }
    return parsed.data;
  }
}

import { ArgumentMetadata, PipeTransform } from '@nestjs/common';
import { ZodType } from 'zod';
import { badRequest } from './errors.js';

/** Validates and transforms request bodies/pipes against a zod schema. */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown, _metadata: ArgumentMetadata) {
    const parsed = this.schema.safeParse(value);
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

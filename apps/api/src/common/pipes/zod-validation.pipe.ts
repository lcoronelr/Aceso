import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Validates request input against a shared @acceso/validation zod schema,
 * per docs/api.md ("every API boundary validates input with a shared zod
 * schema before it reaches domain logic"). Thrown as a plain
 * BadRequestException — AllExceptionsFilter maps 400s to VALIDATION_ERROR.
 */
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);

    if (!result.success) {
      const fields: Record<string, string> = {};
      for (const issue of result.error.issues) {
        fields[issue.path.join('.') || '(root)'] = issue.message;
      }
      throw new BadRequestException({ message: 'Validation failed.', fields });
    }

    return result.data;
  }
}

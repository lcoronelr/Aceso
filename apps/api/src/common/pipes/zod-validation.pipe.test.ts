import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { loginRequestSchema } from '@acceso/validation';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(loginRequestSchema);

  it('returns the parsed value for valid input', () => {
    const result = pipe.transform({ email: 'user@example.com', password: 'hunter22' });

    expect(result).toEqual({ email: 'user@example.com', password: 'hunter22' });
  });

  it('throws BadRequestException with a field map for invalid input', () => {
    try {
      pipe.transform({ email: 'not-an-email' });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      const response = (error as BadRequestException).getResponse() as {
        message: string;
        fields: Record<string, string>;
      };
      expect(response.fields.email).toBeDefined();
      expect(response.fields.password).toBeDefined();
    }
  });
});

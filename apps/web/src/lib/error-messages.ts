import type { Dictionary } from '@/i18n/get-dictionary';
import { ApiError } from './api';

/**
 * Maps an API error to a natural-language message in the current locale
 * — never the raw backend `error.message` (English, written for
 * developers/logs) and never a Prisma/stack-trace detail (the API layer
 * already strips those before this ever reaches the browser; see
 * AllExceptionsFilter). Every ErrorCode the API can return has an entry
 * in dictionary.errors; an unrecognized/network-level failure falls back
 * to dictionary.errors.default. See docs/security.md "Error experience."
 */
export function getErrorMessage(error: unknown, dictionary: Dictionary): string {
  if (error instanceof ApiError) {
    const messages = dictionary.errors as Record<string, string>;
    return messages[error.code] ?? messages.default!;
  }
  return dictionary.errors.default;
}

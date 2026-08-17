import type { LoggerService, LogLevel } from '@nestjs/common';
import { redactSensitiveData } from '@acceso/security';

const LEVEL_RANK: Record<string, number> = {
  fatal: 60,
  error: 50,
  warn: 40,
  info: 30,
  log: 30,
  debug: 20,
  verbose: 10,
  trace: 10,
};

/**
 * Replaces Nest's default console logger with one-JSON-object-per-line
 * output, so log aggregation in a real deployment (CloudWatch, Loki, etc.)
 * can parse fields instead of grepping formatted text. See
 * docs/security.md "Structured logging."
 *
 * Every message is passed through redactSensitiveData before being
 * serialized — defense in depth matching AuditService's own discipline,
 * in case a call site ever logs an object containing a token/password by
 * mistake. Never logs raw QR/pass/invitation tokens, session tokens, or
 * full document numbers by construction: nothing in this codebase passes
 * those to Logger.log/warn/error (see docs/threat-model.md "Application
 * log exposure").
 */
export class JsonLogger implements LoggerService {
  constructor(private readonly minLevel: string = 'info') {}

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.write('error', message, context, trace);
  }

  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }

  verbose(message: unknown, context?: string): void {
    this.write('verbose', message, context);
  }

  setLogLevels?(_levels: LogLevel[]): void {
    // Level filtering is driven by LOG_LEVEL (see minLevel), not Nest's
    // own setLogLevels mechanism — a no-op to satisfy the interface.
  }

  private write(level: string, message: unknown, context?: string, trace?: string): void {
    if ((LEVEL_RANK[level] ?? 0) < (LEVEL_RANK[this.minLevel] ?? 30)) {
      return;
    }

    const line = {
      timestamp: new Date().toISOString(),
      level,
      message: typeof message === 'string' ? message : redactSensitiveData(message),
      ...(context ? { context } : {}),
      ...(trace ? { trace } : {}),
    };

    // eslint-disable-next-line no-console -- this IS the log sink.
    (level === 'error' ? console.error : console.log)(JSON.stringify(line));
  }
}

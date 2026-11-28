import { randomUUID } from 'node:crypto';
import pino, { type Logger } from 'pino';

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface LoggerOptions {
  service: string;
  level?: LogLevel;
  pretty?: boolean;
}

const SENSITIVE_KEYS = [
  'password',
  'secret',
  'token',
  'authorization',
  'apiKey',
  'api_key',
  'database_url',
  'DATABASE_URL',
  'enrollmentCode',
  'credential',
  'passwordHash',
  'tokenHash',
  'codeHash',
  'credentialHash',
  'approvalToken',
  'contentText',
] as const;

export function createLogger(options: LoggerOptions): Logger {
  return pino({
    name: options.service,
    level: options.level ?? 'info',
    redact: {
      paths: [
        ...SENSITIVE_KEYS,
        ...SENSITIVE_KEYS.map((key) => `*.${key}`),
        'req.headers.authorization',
      ],
      censor: '[REDACTED]',
    },
  });
}

export function createRequestId(existing?: string): string {
  return existing && existing.trim().length > 0 ? existing : randomUUID();
}

export function createCorrelationId(existing?: string): string {
  return createRequestId(existing);
}

/** OpenTelemetry-compatible attribute bag for future tracing wiring. */
export interface TraceContext {
  traceId?: string;
  spanId?: string;
  requestId: string;
  correlationId: string;
}

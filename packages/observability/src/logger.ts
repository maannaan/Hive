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
  'snippet',
  'q',
  'query',
  'normalizedQuery',
  'expectedContentHash',
  'evidence',
  'question',
  'answer',
  'claims',
  'goal',
  'steps',
  'acceptanceCheck',
  'packExcerpts',
  'body',
  'details',
] as const;

/** Redact sensitive query params embedded in request URLs (pino key redaction cannot). */
export function redactSensitiveQueryParams(url: string): string {
  const qIndex = url.indexOf('?');
  if (qIndex === -1) return url;
  const path = url.slice(0, qIndex);
  const params = new URLSearchParams(url.slice(qIndex + 1));
  let changed = false;
  for (const key of ['q', 'query', 'normalizedQuery']) {
    if (params.has(key)) {
      params.set(key, '[REDACTED]');
      changed = true;
    }
  }
  if (!changed) return url;
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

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
    serializers: {
      req(req: { method?: string; url?: string; headers?: unknown }) {
        const base = pino.stdSerializers.req(req as Parameters<typeof pino.stdSerializers.req>[0]);
        if (typeof base.url === 'string') {
          base.url = redactSensitiveQueryParams(base.url);
        }
        return base;
      },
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

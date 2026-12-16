import { describe, expect, it } from 'vitest';
import {
  createCorrelationId,
  createLogger,
  createRequestId,
  redactSensitiveQueryParams,
} from './logger.js';

describe('observability', () => {
  it('creates request ids', () => {
    expect(createRequestId('abc')).toBe('abc');
    expect(createRequestId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('creates a logger without throwing', () => {
    const logger = createLogger({ service: 'test', level: 'silent' });
    expect(logger).toBeDefined();
    expect(createCorrelationId('corr-1')).toBe('corr-1');
  });

  it('redacts search query params embedded in request URLs', () => {
    expect(
      redactSensitiveQueryParams(
        '/api/v1/projects/x/context/search?q=secret%20term&limit=20&offset=0',
      ),
    ).toBe('/api/v1/projects/x/context/search?q=%5BREDACTED%5D&limit=20&offset=0');
    expect(redactSensitiveQueryParams('/health')).toBe('/health');
  });

  it('redacts assemble payload fields in logs', () => {
    const writes: string[] = [];
    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: unknown, ...args: unknown[]) => {
      writes.push(String(chunk));
      if (typeof args[args.length - 1] === 'function') {
        (args[args.length - 1] as () => void)();
      }
      return true;
    }) as typeof process.stdout.write;

    try {
      const logger = createLogger({ service: 'test', level: 'info' });
      logger.info({
        expectedContentHash: 'hash-secret-1234567890',
        evidence: [{ evidenceRef: { contextItemId: 'abc' } }],
        question: 'secret question about the pack',
        answer: 'secret answer excerpt',
        claims: [{ text: 'secret claim text' }],
        goal: 'secret plan goal',
        acceptanceCheck: 'secret acceptance check',
      });
      (logger as { flush?: () => void }).flush?.();
    } finally {
      process.stdout.write = originalWrite;
    }

    const output = writes.join('');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toContain('hash-secret-1234567890');
    expect(output).not.toContain('"contextItemId":"abc"');
    expect(output).not.toContain('secret question about the pack');
    expect(output).not.toContain('secret answer excerpt');
    expect(output).not.toContain('secret claim text');
    expect(output).not.toContain('secret plan goal');
    expect(output).not.toContain('secret acceptance check');
  });
});

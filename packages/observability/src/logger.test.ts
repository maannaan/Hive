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
});

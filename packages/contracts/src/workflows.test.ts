import { describe, expect, it } from 'vitest';
import { DemoWorkflowStartRequestSchema, HealthResponseSchema } from './index.js';

describe('contracts', () => {
  it('validates health response', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      service: 'hive-api',
      timestamp: new Date().toISOString(),
    });
    expect(parsed.status).toBe('ok');
  });

  it('rejects empty demo task names', () => {
    const result = DemoWorkflowStartRequestSchema.safeParse({ taskName: '  ' });
    expect(result.success).toBe(false);
  });

  it('accepts valid demo start requests', () => {
    const result = DemoWorkflowStartRequestSchema.safeParse({ taskName: 'demo-task' });
    expect(result.success).toBe(true);
  });
});

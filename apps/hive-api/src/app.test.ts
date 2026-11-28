import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { ApiConfig } from '@hive/config';

const testConfig: ApiConfig = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://hive:hive@localhost:5432/hive',
  TEMPORAL_ADDRESS: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233',
  TEMPORAL_NAMESPACE: process.env.TEMPORAL_NAMESPACE ?? 'default',
  TEMPORAL_TASK_QUEUE: process.env.TEMPORAL_TASK_QUEUE ?? 'hive-demo',
  HIVE_API_HOST: '127.0.0.1',
  HIVE_API_PORT: 3010,
};

describe('hive-api health', () => {
  const appPromise = buildApp({ config: testConfig });

  afterAll(async () => {
    const app = await appPromise;
    await app.close();
  });

  it('GET /health returns ok', async () => {
    const app = await appPromise;
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', service: 'hive-api' });
  });

  it('GET /api/v1/health returns ok', async () => {
    const app = await appPromise;
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json().status).toBe('ok');
  });

  it('GET /ready reports dependency statuses', async () => {
    const app = await appPromise;
    const response = await app.inject({ method: 'GET', url: '/ready' });
    expect([200, 503]).toContain(response.statusCode);
    const body = response.json();
    expect(body.service).toBe('hive-api');
    expect(Array.isArray(body.dependencies)).toBe(true);
    expect(body.dependencies.map((d: { name: string }) => d.name).sort()).toEqual([
      'postgresql',
      'temporal',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { checkDatabaseHealth, createDatabaseClient } from './index.js';

const runIntegration = process.env.HIVE_INTEGRATION === '1';

describe.runIf(runIntegration)('database connection', () => {
  it('connects and responds to select 1', async () => {
    const connectionString =
      process.env.DATABASE_URL ?? 'postgresql://hive:hive@localhost:5432/hive';
    const client = createDatabaseClient(connectionString);
    try {
      const health = await checkDatabaseHealth(client.sql);
      expect(health.ok).toBe(true);
    } finally {
      await client.close();
    }
  });
});

import { describe, expect, it } from 'vitest';
import { loadApiConfig, loadConnectorConfig, loadEyeConfig } from './env.js';

describe('config', () => {
  it('loads api config with defaults', () => {
    const config = loadApiConfig({
      DATABASE_URL: 'postgresql://hive:hive@localhost:5432/hive',
    });
    expect(config.HIVE_API_PORT).toBe(3010);
    expect(config.TEMPORAL_TASK_QUEUE).toBe('hive-demo');
  });

  it('rejects eye config with database urls (no DATABASE_URL required)', () => {
    const config = loadEyeConfig({
      NEXT_PUBLIC_HIVE_API_URL: 'http://localhost:3010',
    });
    expect(config.NEXT_PUBLIC_HIVE_API_URL).toBe('http://localhost:3010');
    expect('DATABASE_URL' in config).toBe(false);
  });

  it('loads connector config without database url', () => {
    const config = loadConnectorConfig({
      HIVE_API_URL: 'http://localhost:3010',
    });
    expect(config.HIVE_API_URL).toBe('http://localhost:3010');
    expect('DATABASE_URL' in config).toBe(false);
  });
});

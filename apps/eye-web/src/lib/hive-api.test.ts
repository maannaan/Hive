import { describe, expect, it } from 'vitest';
import { getHiveApiUrl } from './hive-api';

describe('eye hive api client', () => {
  it('defaults to local hive-api', () => {
    expect(getHiveApiUrl()).toMatch(/^http:\/\/localhost:3010/);
  });
});

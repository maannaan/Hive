import { describe, expect, it, vi } from 'vitest';
import type { Database } from '@hive/database';
import { deleteUserAccount } from './auth-service.js';

describe('deleteUserAccount transaction boundary', () => {
  it('propagates failure inside db.transaction so Postgres rolls back', async () => {
    const fakeTx = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => [{ id: 'user-1' }]),
          })),
        })),
      })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => {
            throw new Error('simulated db failure');
          }),
        })),
      })),
    };

    const fakeDb = {
      transaction: vi.fn(async (fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx)),
    } as unknown as Database;

    await expect(deleteUserAccount(fakeDb, 'user-1')).rejects.toThrow('simulated db failure');
    expect(fakeDb.transaction).toHaveBeenCalledTimes(1);
  });
});

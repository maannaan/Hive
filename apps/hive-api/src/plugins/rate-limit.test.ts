import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRateLimitPreHandler, getRateLimitStore } from './rate-limit.js';

describe('rate-limit preHandler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reclaims expired buckets and bounds memory under high-cardinality identities', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));

    const app = Fastify();
    const limit = createRateLimitPreHandler(app, 'test.route', {
      max: 2,
      windowMs: 60_000,
      keyBy: 'ip',
      maxBuckets: 5,
    });

    app.get('/limited', { preHandler: limit }, async () => ({ ok: true }));

    // Fill all 5 active slots with distinct IPs.
    for (let i = 0; i < 5; i += 1) {
      const res = await app.inject({
        method: 'GET',
        url: '/limited',
        remoteAddress: `10.0.0.${i + 1}`,
      });
      expect(res.statusCode).toBe(200);
    }
    expect(getRateLimitStore(app).size).toBe(5);

    // Exhaust limit for 10.0.0.1 while active.
    expect(
      (await app.inject({ method: 'GET', url: '/limited', remoteAddress: '10.0.0.1' })).statusCode,
    ).toBe(200);
    const blocked = await app.inject({
      method: 'GET',
      url: '/limited',
      remoteAddress: '10.0.0.1',
    });
    expect(blocked.statusCode).toBe(429);

    // A 6th distinct IP while all 5 buckets are active fails closed (429) without evicting 10.0.0.1.
    const overflow = await app.inject({
      method: 'GET',
      url: '/limited',
      remoteAddress: '10.0.0.99',
    });
    expect(overflow.statusCode).toBe(429);
    expect(getRateLimitStore(app).size).toBe(5);

    // 10.0.0.1 is still blocked (no bypass via eviction).
    expect(
      (await app.inject({ method: 'GET', url: '/limited', remoteAddress: '10.0.0.1' })).statusCode,
    ).toBe(429);

    // Advance past windowMs: expired buckets are pruned when new traffic arrives.
    vi.advanceTimersByTime(60_001);
    const afterExpiry = await app.inject({
      method: 'GET',
      url: '/limited',
      remoteAddress: '10.0.0.200',
    });
    expect(afterExpiry.statusCode).toBe(200);
    expect(getRateLimitStore(app).size).toBe(1);

    await app.close();
  });
});

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export interface RateLimitRule {
  max: number;
  windowMs: number;
  keyBy: 'user' | 'ip';
  maxBuckets?: number;
}

type Bucket = {
  count: number;
  resetAt: number;
};

export const DEFAULT_MAX_RATE_LIMIT_BUCKETS = 10_000;

const appStores = new WeakMap<FastifyInstance, Map<string, Bucket>>();

export function getRateLimitStore(app: FastifyInstance): Map<string, Bucket> {
  let store = appStores.get(app);
  if (!store) {
    store = new Map();
    appStores.set(app, store);
  }
  return store;
}

function pruneExpiredBuckets(store: Map<string, Bucket>, now: number): void {
  for (const [key, bucket] of store) {
    if (bucket.resetAt <= now) {
      store.delete(key);
    }
  }
}

export function createRateLimitPreHandler(
  app: FastifyInstance,
  routeKey: string,
  rule: RateLimitRule,
) {
  const maxBuckets = rule.maxBuckets ?? DEFAULT_MAX_RATE_LIMIT_BUCKETS;

  return async function rateLimitPreHandler(request: FastifyRequest, reply: FastifyReply) {
    const store = getRateLimitStore(app);
    const identity = rule.keyBy === 'user' ? (request.authUser?.id ?? request.ip) : request.ip;
    const bucketKey = `${routeKey}:${rule.keyBy}:${identity}`;
    const now = Date.now();
    const existing = store.get(bucketKey);

    let bucket: Bucket;
    if (!existing || existing.resetAt <= now) {
      if (existing) {
        store.delete(bucketKey);
      }
      if (store.size >= maxBuckets) {
        pruneExpiredBuckets(store, now);
      }
      // Fail closed if all slots are held by active (non-expired) buckets so active limits cannot be bypassed.
      if (store.size >= maxBuckets) {
        const retryAfterSeconds = Math.max(1, Math.ceil(rule.windowMs / 1000));
        reply.header('retry-after', String(retryAfterSeconds));
        return reply.status(429).send({
          error: 'RATE_LIMITED',
          message: `Rate limit capacity exceeded for ${routeKey}. Retry after ${retryAfterSeconds}s.`,
          retryAfterSeconds,
          requestId: request.id,
        });
      }
      bucket = { count: 1, resetAt: now + rule.windowMs };
      store.set(bucketKey, bucket);
    } else {
      existing.count += 1;
      bucket = existing;
    }

    if (bucket.count > rule.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      reply.header('retry-after', String(retryAfterSeconds));
      return reply.status(429).send({
        error: 'RATE_LIMITED',
        message: `Rate limit exceeded for ${routeKey}. Retry after ${retryAfterSeconds}s.`,
        retryAfterSeconds,
        requestId: request.id,
      });
    }
  };
}

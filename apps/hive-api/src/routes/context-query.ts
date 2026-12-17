import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ContextQueryRequestSchema, ContextQueryResponseSchema } from '@hive/contracts';
import type { ContextItemType } from '@hive/domain';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import { createRateLimitPreHandler } from '../plugins/rate-limit.js';
import {
  queryProjectContextEvidence,
  queryWorkspaceContextEvidence,
} from '../services/context-query.js';

function toServiceInput(body: z.infer<typeof ContextQueryRequestSchema>) {
  return {
    query: body.query,
    limit: body.limit,
    offset: body.offset,
    ...(body.filters
      ? {
          filters: {
            ...(body.filters.itemType
              ? { itemType: body.filters.itemType as ContextItemType }
              : {}),
            ...(body.filters.sourceWorkspaceId
              ? { sourceWorkspaceId: body.filters.sourceWorkspaceId }
              : {}),
          },
        }
      : {}),
  };
}

export async function registerContextQueryRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  // Rate limit: 60 evidence queries per minute per authenticated user.
  const queryRateLimit = createRateLimitPreHandler(app, 'context.query', {
    max: 60,
    windowMs: 60_000,
    keyBy: 'user',
  });

  typed.post(
    '/api/v1/projects/:projectId/context/query',
    {
      preHandler: [requireUserAuth, queryRateLimit],
      schema: {
        tags: ['context-query'],
        params: z.object({ projectId: z.string().uuid() }),
        body: ContextQueryRequestSchema,
        response: { 200: ContextQueryResponseSchema },
      },
    },
    async (request) =>
      queryProjectContextEvidence(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        toServiceInput(request.body),
      ),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/query',
    {
      preHandler: [requireUserAuth, queryRateLimit],
      schema: {
        tags: ['context-query'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: ContextQueryRequestSchema,
        response: { 200: ContextQueryResponseSchema },
      },
    },
    async (request) =>
      queryWorkspaceContextEvidence(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        toServiceInput(request.body),
      ),
  );
}

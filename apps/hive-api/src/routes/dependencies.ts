import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  DependencyImpactQuerySchema,
  DependencyImpactResponseSchema,
  RefreshDependenciesResponseSchema,
} from '@hive/contracts';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import { listProjectDependents, refreshProjectDependencies } from '../services/dependencies.js';

export async function registerDependencyRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ projectId: z.string().uuid() });

  typed.post(
    '/api/v1/projects/:projectId/dependencies',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['dependencies'],
        params,
        response: { 200: RefreshDependenciesResponseSchema },
      },
    },
    async (request) =>
      refreshProjectDependencies(app.database.db, request.authUser!.id, request.params.projectId),
  );

  typed.get(
    '/api/v1/projects/:projectId/dependencies',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['dependencies'],
        params,
        querystring: DependencyImpactQuerySchema,
        response: { 200: DependencyImpactResponseSchema },
      },
    },
    async (request) =>
      listProjectDependents(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.query.contextItemId,
      ),
  );
}

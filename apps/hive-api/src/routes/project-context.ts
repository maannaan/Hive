import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ContextSearchQuerySchema,
  ContextSearchResponseSchema,
  GetSharedProjectContextResponseSchema,
  ListSharedProjectContextQuerySchema,
  ListSharedProjectContextResponseSchema,
  RemoveSharedProjectContextResponseSchema,
  ReshareProjectContextRequestSchema,
  ReshareProjectContextResponseSchema,
  SharedProjectContextStatusResponseSchema,
} from '@hive/contracts';
import type { ContextItemType } from '@hive/domain';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import {
  getSharedProjectContext,
  getSharedProjectContextStatus,
  listSharedProjectContext,
  removeSharedProjectContext,
  reshareProjectContext,
} from '../services/project-context.js';
import { assertSearchQueryPresent, searchProjectSharedContext } from '../services/retrieval.js';

export async function registerProjectContextRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/v1/projects/:projectId/context/search',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['retrieval'],
        params: z.object({ projectId: z.string().uuid() }),
        querystring: ContextSearchQuerySchema,
        response: { 200: ContextSearchResponseSchema },
      },
    },
    async (request) => {
      assertSearchQueryPresent(request.query.q);
      return searchProjectSharedContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        {
          q: request.query.q,
          limit: request.query.limit,
          offset: request.query.offset,
          ...(request.query.itemType
            ? { itemType: request.query.itemType as ContextItemType }
            : {}),
          ...(request.query.sourceWorkspaceId
            ? { sourceWorkspaceId: request.query.sourceWorkspaceId }
            : {}),
        },
      );
    },
  );

  typed.get(
    '/api/v1/projects/:projectId/shared-context',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['project-context'],
        params: z.object({ projectId: z.string().uuid() }),
        querystring: ListSharedProjectContextQuerySchema,
        response: { 200: ListSharedProjectContextResponseSchema },
      },
    },
    async (request) =>
      listSharedProjectContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.query,
      ),
  );

  typed.get(
    '/api/v1/projects/:projectId/shared-context-status',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['project-context'],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: SharedProjectContextStatusResponseSchema },
      },
    },
    async (request) =>
      getSharedProjectContextStatus(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
      ),
  );

  // Static path before :shareId so "reshare" is never captured as a UUID param.
  typed.post(
    '/api/v1/projects/:projectId/shared-context/reshare',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['project-context'],
        params: z.object({ projectId: z.string().uuid() }),
        body: ReshareProjectContextRequestSchema,
        response: { 200: ReshareProjectContextResponseSchema },
      },
    },
    async (request) =>
      reshareProjectContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.body.sourceContextItemId,
      ),
  );

  typed.get(
    '/api/v1/projects/:projectId/shared-context/:shareId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['project-context'],
        params: z.object({
          projectId: z.string().uuid(),
          shareId: z.string().uuid(),
        }),
        response: { 200: GetSharedProjectContextResponseSchema },
      },
    },
    async (request) =>
      getSharedProjectContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.shareId,
      ),
  );

  typed.delete(
    '/api/v1/projects/:projectId/shared-context/:shareId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['project-context'],
        params: z.object({
          projectId: z.string().uuid(),
          shareId: z.string().uuid(),
        }),
        response: { 200: RemoveSharedProjectContextResponseSchema },
      },
    },
    async (request) =>
      removeSharedProjectContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.shareId,
      ),
  );
}

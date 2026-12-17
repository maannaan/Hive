import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ContextPackResponseSchema,
  ProjectContextAssembleRequestSchema,
  WorkspaceContextAssembleRequestSchema,
} from '@hive/contracts';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import { createRateLimitPreHandler } from '../plugins/rate-limit.js';
import {
  assembleProjectContextPack,
  assembleWorkspaceContextPack,
} from '../services/context-assemble.js';

export async function registerContextAssembleRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  // Rate limit: 40 pack assemblies per minute per authenticated user.
  const assembleRateLimit = createRateLimitPreHandler(app, 'context.assemble', {
    max: 40,
    windowMs: 60_000,
    keyBy: 'user',
  });

  typed.post(
    '/api/v1/projects/:projectId/context/assemble',
    {
      preHandler: [requireUserAuth, assembleRateLimit],
      schema: {
        tags: ['context-assemble'],
        params: z.object({ projectId: z.string().uuid() }),
        body: ProjectContextAssembleRequestSchema,
        response: { 200: ContextPackResponseSchema },
      },
    },
    async (request) => {
      const evidence = request.body.evidence.map((entry) => ({
        evidenceRef: {
          contextItemId: entry.evidenceRef.contextItemId,
          scope: entry.evidenceRef.scope,
          ...(entry.evidenceRef.shareId !== undefined
            ? { shareId: entry.evidenceRef.shareId }
            : {}),
        },
        ...(entry.expectedContentHash !== undefined
          ? { expectedContentHash: entry.expectedContentHash }
          : {}),
      }));
      return assembleProjectContextPack(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        evidence,
      );
    },
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/assemble',
    {
      preHandler: [requireUserAuth, assembleRateLimit],
      schema: {
        tags: ['context-assemble'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: WorkspaceContextAssembleRequestSchema,
        response: { 200: ContextPackResponseSchema },
      },
    },
    async (request) => {
      const evidence = request.body.evidence.map((entry) => ({
        evidenceRef: {
          contextItemId: entry.evidenceRef.contextItemId,
          scope: entry.evidenceRef.scope,
          ...(entry.evidenceRef.shareId !== undefined
            ? { shareId: entry.evidenceRef.shareId }
            : {}),
        },
        ...(entry.expectedContentHash !== undefined
          ? { expectedContentHash: entry.expectedContentHash }
          : {}),
      }));
      return assembleWorkspaceContextPack(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        evidence,
      );
    },
  );
}

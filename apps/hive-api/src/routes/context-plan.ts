import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ContextPlanResponseSchema,
  ProjectContextPlanRequestSchema,
  WorkspaceContextPlanRequestSchema,
} from '@hive/contracts';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import { createRateLimitPreHandler } from '../plugins/rate-limit.js';
import {
  getProjectPlan,
  getWorkspacePlan,
  planProjectContext,
  planWorkspaceContext,
} from '../services/context-plan.js';

function toEvidence(
  evidence: Array<{
    evidenceRef: {
      contextItemId: string;
      scope: 'project_shared' | 'workspace_local';
      shareId?: string | undefined;
    };
    expectedContentHash?: string | undefined;
  }>,
) {
  return evidence.map((entry) => ({
    evidenceRef: {
      contextItemId: entry.evidenceRef.contextItemId,
      scope: entry.evidenceRef.scope,
      ...(entry.evidenceRef.shareId !== undefined ? { shareId: entry.evidenceRef.shareId } : {}),
    },
    ...(entry.expectedContentHash !== undefined
      ? { expectedContentHash: entry.expectedContentHash }
      : {}),
  }));
}

export async function registerContextPlanRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  // Rate limit: 20 plan proposals per minute per authenticated user.
  const planRateLimit = createRateLimitPreHandler(app, 'context.plan', {
    max: 20,
    windowMs: 60_000,
    keyBy: 'user',
  });
  const model = {
    url: app.config.HIVE_ANSWER_MODEL_URL,
    apiKey: app.config.HIVE_ANSWER_MODEL_API_KEY,
  };

  typed.post(
    '/api/v1/projects/:projectId/context/plan',
    {
      preHandler: [requireUserAuth, planRateLimit],
      schema: {
        tags: ['context-plan'],
        params: z.object({ projectId: z.string().uuid() }),
        body: ProjectContextPlanRequestSchema,
        response: { 200: ContextPlanResponseSchema },
      },
    },
    async (request) =>
      planProjectContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        {
          question: request.body.question,
          evidence: toEvidence(request.body.evidence),
        },
        model,
      ),
  );

  typed.get(
    '/api/v1/projects/:projectId/plans/:planId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-plan'],
        params: z.object({ projectId: z.string().uuid(), planId: z.string().uuid() }),
        response: { 200: ContextPlanResponseSchema },
      },
    },
    async (request) =>
      getProjectPlan(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.planId,
      ),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/plan',
    {
      preHandler: [requireUserAuth, planRateLimit],
      schema: {
        tags: ['context-plan'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: WorkspaceContextPlanRequestSchema,
        response: { 200: ContextPlanResponseSchema },
      },
    },
    async (request) =>
      planWorkspaceContext(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        {
          question: request.body.question,
          evidence: toEvidence(request.body.evidence),
        },
        model,
      ),
  );

  typed.get(
    '/api/v1/workspaces/:workspaceId/plans/:planId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-plan'],
        params: z.object({ workspaceId: z.string().uuid(), planId: z.string().uuid() }),
        response: { 200: ContextPlanResponseSchema },
      },
    },
    async (request) =>
      getWorkspacePlan(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        request.params.planId,
      ),
  );
}

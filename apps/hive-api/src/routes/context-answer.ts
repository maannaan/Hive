import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ContextAnswerResponseSchema,
  ProjectContextAnswerRequestSchema,
  WorkspaceContextAnswerRequestSchema,
} from '@hive/contracts';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import { createRateLimitPreHandler } from '../plugins/rate-limit.js';
import { answerProjectContext, answerWorkspaceContext } from '../services/context-answer.js';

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

export async function registerContextAnswerRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  // Rate limit: 20 cited answers per minute per authenticated user.
  const answerRateLimit = createRateLimitPreHandler(app, 'context.answer', {
    max: 20,
    windowMs: 60_000,
    keyBy: 'user',
  });
  const model = {
    url: app.config.HIVE_ANSWER_MODEL_URL,
    apiKey: app.config.HIVE_ANSWER_MODEL_API_KEY,
  };

  typed.post(
    '/api/v1/projects/:projectId/context/answer',
    {
      preHandler: [requireUserAuth, answerRateLimit],
      schema: {
        tags: ['context-answer'],
        params: z.object({ projectId: z.string().uuid() }),
        body: ProjectContextAnswerRequestSchema,
        response: { 200: ContextAnswerResponseSchema },
      },
    },
    async (request) =>
      answerProjectContext(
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

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/answer',
    {
      preHandler: [requireUserAuth, answerRateLimit],
      schema: {
        tags: ['context-answer'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: WorkspaceContextAnswerRequestSchema,
        response: { 200: ContextAnswerResponseSchema },
      },
    },
    async (request) =>
      answerWorkspaceContext(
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
}

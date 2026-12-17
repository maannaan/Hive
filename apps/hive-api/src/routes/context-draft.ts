import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ActionApprovalResponseSchema,
  ActionDraftResponseSchema,
  RequestDraftApprovalSchema,
  RevokeApprovalResponseSchema,
  WriteDraftRequestSchema,
} from '@hive/contracts';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import { createRateLimitPreHandler } from '../plugins/rate-limit.js';
import {
  getProjectDraft,
  requestProjectDraftApproval,
  requestWorkspaceDraftApproval,
  revokeProjectDraftApproval,
  revokeWorkspaceDraftApproval,
  writeProjectDraft,
  writeWorkspaceDraft,
} from '../services/context-draft.js';

export async function registerContextDraftRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  // Rate limit: 20 draft writes per minute per authenticated user.
  const draftWriteRateLimit = createRateLimitPreHandler(app, 'context.draft', {
    max: 20,
    windowMs: 60_000,
    keyBy: 'user',
  });
  const planParams = z.object({
    projectId: z.string().uuid(),
    planId: z.string().uuid(),
  });

  typed.post(
    '/api/v1/projects/:projectId/plans/:planId/approvals',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-draft'],
        params: planParams,
        body: RequestDraftApprovalSchema,
        response: { 200: ActionApprovalResponseSchema },
      },
    },
    async (request) =>
      requestProjectDraftApproval(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.planId,
        request.body.stepId,
      ),
  );

  typed.post(
    '/api/v1/projects/:projectId/plans/:planId/approvals/:approvalId/revoke',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-draft'],
        params: planParams.extend({ approvalId: z.string().uuid() }),
        response: { 200: RevokeApprovalResponseSchema },
      },
    },
    async (request) =>
      revokeProjectDraftApproval(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.planId,
        request.params.approvalId,
      ),
  );

  typed.post(
    '/api/v1/projects/:projectId/plans/:planId/drafts',
    {
      preHandler: [requireUserAuth, draftWriteRateLimit],
      schema: {
        tags: ['context-draft'],
        params: planParams,
        body: WriteDraftRequestSchema,
        response: { 200: ActionDraftResponseSchema },
      },
    },
    async (request) =>
      writeProjectDraft(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.planId,
        request.body.approvalId,
      ),
  );

  typed.get(
    '/api/v1/projects/:projectId/plans/:planId/drafts/:draftId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-draft'],
        params: planParams.extend({ draftId: z.string().uuid() }),
        response: { 200: ActionDraftResponseSchema },
      },
    },
    async (request) =>
      getProjectDraft(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.planId,
        request.params.draftId,
      ),
  );

  const workspaceParams = z.object({
    workspaceId: z.string().uuid(),
    planId: z.string().uuid(),
  });

  typed.post(
    '/api/v1/workspaces/:workspaceId/plans/:planId/approvals',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-draft'],
        params: workspaceParams,
        body: RequestDraftApprovalSchema,
        response: { 200: ActionApprovalResponseSchema },
      },
    },
    async (request) =>
      requestWorkspaceDraftApproval(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        request.params.planId,
        request.body.stepId,
      ),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/plans/:planId/approvals/:approvalId/revoke',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context-draft'],
        params: workspaceParams.extend({ approvalId: z.string().uuid() }),
        response: { 200: RevokeApprovalResponseSchema },
      },
    },
    async (request) =>
      revokeWorkspaceDraftApproval(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        request.params.planId,
        request.params.approvalId,
      ),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/plans/:planId/drafts',
    {
      preHandler: [requireUserAuth, draftWriteRateLimit],
      schema: {
        tags: ['context-draft'],
        params: workspaceParams,
        body: WriteDraftRequestSchema,
        response: { 200: ActionDraftResponseSchema },
      },
    },
    async (request) =>
      writeWorkspaceDraft(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
        request.params.planId,
        request.body.approvalId,
      ),
  );
}

import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  CreateProjectInvitationRequestSchema,
  CreateWorkItemRequestSchema,
  HandoffWorkItemRequestSchema,
  ListActivityResponseSchema,
  ListProjectInvitationsResponseSchema,
  ListWorkItemsResponseSchema,
  ProjectInvitationResponseSchema,
  WorkItemResponseSchema,
} from '@hive/contracts';
import { z } from 'zod';
import { requireUserAuth } from '../plugins/auth.js';
import {
  acceptInvitation,
  createWorkItem,
  handoffWorkItem,
  inviteToProject,
  listMyActivity,
  listMyInvitations,
  listProjectActivity,
  listWorkItems,
} from '../services/team.js';

export async function registerTeamRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/v1/invitations',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        response: { 200: ListProjectInvitationsResponseSchema },
      },
    },
    async (request) => ({
      invitations: await listMyInvitations(app.database.db, request.authUser!.id),
    }),
  );

  typed.post(
    '/api/v1/invitations/:invitationId/accept',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        params: z.object({ invitationId: z.string().uuid() }),
        response: { 200: ProjectInvitationResponseSchema },
      },
    },
    async (request) => ({
      invitation: await acceptInvitation(
        app.database.db,
        request.authUser!.id,
        request.params.invitationId,
      ),
    }),
  );

  typed.post(
    '/api/v1/projects/:projectId/invitations',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        params: z.object({ projectId: z.string().uuid() }),
        body: CreateProjectInvitationRequestSchema,
        response: { 201: ProjectInvitationResponseSchema },
      },
    },
    async (request, reply) => {
      const invitation = await inviteToProject(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.body.email,
      );
      return reply.status(201).send({ invitation });
    },
  );

  typed.get(
    '/api/v1/activity',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        response: { 200: ListActivityResponseSchema },
      },
    },
    async (request) => ({
      events: await listMyActivity(app.database.db, request.authUser!.id),
    }),
  );

  typed.get(
    '/api/v1/projects/:projectId/activity',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: ListActivityResponseSchema },
      },
    },
    async (request) => ({
      events: await listProjectActivity(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
      ),
    }),
  );

  typed.post(
    '/api/v1/projects/:projectId/work-items',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        params: z.object({ projectId: z.string().uuid() }),
        body: CreateWorkItemRequestSchema,
        response: { 201: WorkItemResponseSchema },
      },
    },
    async (request, reply) => {
      const workItem = await createWorkItem(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        {
          title: request.body.title,
          ...(request.body.details !== undefined ? { details: request.body.details } : {}),
        },
      );
      return reply.status(201).send({ workItem });
    },
  );

  typed.get(
    '/api/v1/projects/:projectId/work-items',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: ListWorkItemsResponseSchema },
      },
    },
    async (request) => ({
      workItems: await listWorkItems(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
      ),
    }),
  );

  typed.post(
    '/api/v1/projects/:projectId/work-items/:workItemId/handoff',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['team'],
        params: z.object({ projectId: z.string().uuid(), workItemId: z.string().uuid() }),
        body: HandoffWorkItemRequestSchema,
        response: { 200: WorkItemResponseSchema },
      },
    },
    async (request) => ({
      workItem: await handoffWorkItem(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.params.workItemId,
        request.body.email,
      ),
    }),
  );
}

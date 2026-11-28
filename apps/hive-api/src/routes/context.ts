import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ContextActionResponseSchema,
  ContextApprovalRequestSchema,
  ContextApprovalResponseSchema,
  ContextPreviewRequestSchema,
  ContextPreviewResponseSchema,
  ContextSyncRequestSchema,
  ContextSyncResponseSchema,
  DisconnectResponseSchema,
  GetContextItemResponseSchema,
  ListContextItemsResponseSchema,
  SyncStatusResponseSchema,
} from '@hive/contracts';
import { DomainError } from '@hive/domain';
import { z } from 'zod';
import { requireUserAuth, requireWorkspaceAuth } from '../plugins/auth.js';
import {
  approveContext,
  clearWorkspaceContext,
  deleteContextItem,
  disconnectConnector,
  getContextItem,
  getSyncStatus,
  listProjectContext,
  listWorkspaceContext,
  previewContext,
  syncContext,
} from '../services/context.js';

export async function registerContextRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/preview',
    {
      preHandler: requireWorkspaceAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: ContextPreviewRequestSchema,
        response: { 200: ContextPreviewResponseSchema },
      },
    },
    async (request) => {
      if (!request.workspaceCredential) {
        throw new DomainError('UNAUTHORIZED', 'Missing workspace credential');
      }
      return previewContext(
        app.database.db,
        request.workspaceCredential,
        request.params.workspaceId,
        request.body,
      );
    },
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/approvals',
    {
      preHandler: requireWorkspaceAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: ContextApprovalRequestSchema,
        response: { 200: ContextApprovalResponseSchema },
      },
    },
    async (request) => {
      if (!request.workspaceCredential) {
        throw new DomainError('UNAUTHORIZED', 'Missing workspace credential');
      }
      return approveContext(
        app.database.db,
        request.workspaceCredential,
        request.params.workspaceId,
        request.body,
      );
    },
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/sync',
    {
      preHandler: requireWorkspaceAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: ContextSyncRequestSchema,
        response: { 200: ContextSyncResponseSchema },
      },
    },
    async (request) => {
      if (!request.workspaceCredential) {
        throw new DomainError('UNAUTHORIZED', 'Missing workspace credential');
      }
      return syncContext(app.database.db, request.workspaceCredential, request.params.workspaceId, {
        ...request.body,
        deletionManifest: request.body.deletionManifest ?? [],
      });
    },
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/context/disconnect',
    {
      preHandler: requireWorkspaceAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: DisconnectResponseSchema },
      },
    },
    async (request) => {
      if (!request.workspaceCredential) {
        throw new DomainError('UNAUTHORIZED', 'Missing workspace credential');
      }
      return disconnectConnector(
        app.database.db,
        request.workspaceCredential,
        request.params.workspaceId,
      );
    },
  );

  typed.get(
    '/api/v1/projects/:projectId/context',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context'],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: ListContextItemsResponseSchema },
      },
    },
    async (request) => ({
      items: await listProjectContext(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
      ),
    }),
  );

  typed.get(
    '/api/v1/workspaces/:workspaceId/context',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: ListContextItemsResponseSchema },
      },
    },
    async (request) => ({
      items: await listWorkspaceContext(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
      ),
    }),
  );

  typed.get(
    '/api/v1/context/:itemId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context'],
        params: z.object({ itemId: z.string().uuid() }),
        response: { 200: GetContextItemResponseSchema },
      },
    },
    async (request) => ({
      item: await getContextItem(app.database.db, request.authUser!.id, request.params.itemId),
    }),
  );

  typed.get(
    '/api/v1/workspaces/:workspaceId/sync-status',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: SyncStatusResponseSchema },
      },
    },
    async (request) =>
      getSyncStatus(app.database.db, request.authUser!.id, request.params.workspaceId),
  );

  typed.delete(
    '/api/v1/context/:itemId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context'],
        params: z.object({ itemId: z.string().uuid() }),
        response: { 200: ContextActionResponseSchema },
      },
    },
    async (request) =>
      deleteContextItem(app.database.db, request.authUser!.id, request.params.itemId),
  );

  typed.delete(
    '/api/v1/workspaces/:workspaceId/context',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['context'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: ContextActionResponseSchema },
      },
    },
    async (request) =>
      clearWorkspaceContext(app.database.db, request.authUser!.id, request.params.workspaceId),
  );
}

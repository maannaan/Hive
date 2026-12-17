import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AccountExportResponseSchema,
  AuthTokenResponseSchema,
  CreateEnrollmentCodeResponseSchema,
  CreateOrganizationRequestSchema,
  CreateOrganizationResponseSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  DeleteAccountResponseSchema,
  EnrollWorkspaceRequestSchema,
  EnrollWorkspaceResponseSchema,
  GetWorkspaceResponseSchema,
  HeartbeatResponseSchema,
  ListOrganizationsResponseSchema,
  ListProjectsResponseSchema,
  ListWorkspacesResponseSchema,
  LoginRequestSchema,
  MeResponseSchema,
  RegisterRequestSchema,
  RegisterWorkspaceRequestSchema,
  RegisterWorkspaceResponseSchema,
  UpdateWorkspacePermissionsRequestSchema,
  UpdateWorkspacePermissionsResponseSchema,
  WorkspaceActionResponseSchema,
} from '@hive/contracts';
import { DomainError } from '@hive/domain';
import { z } from 'zod';
import { requireUserAuth, requireWorkspaceAuth } from '../plugins/auth.js';
import { createRateLimitPreHandler } from '../plugins/rate-limit.js';
import {
  deleteUserAccount,
  exportUserAccount,
  loginUser,
  registerUser,
} from '../services/auth-service.js';
import { createOrganization, listOrganizationsForUser } from '../services/organizations.js';
import { createProject, listProjectsForOrganization } from '../services/projects.js';
import { serializeUser } from '../services/serialize.js';
import {
  createEnrollmentCode,
  disableWorkspace,
  enrollWorkspace,
  getWorkspaceForUser,
  heartbeatWorkspace,
  listWorkspacesForProject,
  registerWorkspace,
  revokeWorkspace,
  updateWorkspacePermissions,
} from '../services/workspaces.js';

export async function registerIdentityRoutes(app: FastifyInstance) {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  // Rate limits: 10 registrations/min and 20 logins/min per client IP.
  const registerRateLimit = createRateLimitPreHandler(app, 'auth.register', {
    max: 10,
    windowMs: 60_000,
    keyBy: 'ip',
  });
  const loginRateLimit = createRateLimitPreHandler(app, 'auth.login', {
    max: 20,
    windowMs: 60_000,
    keyBy: 'ip',
  });

  typed.post(
    '/api/v1/auth/register',
    {
      preHandler: registerRateLimit,
      schema: {
        tags: ['auth'],
        body: RegisterRequestSchema,
        response: { 201: AuthTokenResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await registerUser(app.database.db, request.body);
      return reply.status(201).send(result);
    },
  );

  typed.post(
    '/api/v1/auth/login',
    {
      preHandler: loginRateLimit,
      schema: {
        tags: ['auth'],
        body: LoginRequestSchema,
        response: { 200: AuthTokenResponseSchema },
      },
    },
    async (request) => loginUser(app.database.db, request.body),
  );

  typed.get(
    '/api/v1/me',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['auth'],
        response: { 200: MeResponseSchema },
      },
    },
    async (request) => {
      if (!request.authUser) {
        throw new DomainError('UNAUTHORIZED', 'Not authenticated');
      }
      return { user: serializeUser(request.authUser) };
    },
  );

  typed.get(
    '/api/v1/me/export',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['auth'],
        response: { 200: AccountExportResponseSchema },
      },
    },
    async (request) => exportUserAccount(app.database.db, request.authUser!.id),
  );

  typed.delete(
    '/api/v1/me',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['auth'],
        response: { 200: DeleteAccountResponseSchema },
      },
    },
    async (request) => deleteUserAccount(app.database.db, request.authUser!.id),
  );

  typed.post(
    '/api/v1/organizations',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['organizations'],
        body: CreateOrganizationRequestSchema,
        response: { 201: CreateOrganizationResponseSchema },
      },
    },
    async (request, reply) => {
      const organization = await createOrganization(
        app.database.db,
        request.authUser!.id,
        request.body.name,
      );
      return reply.status(201).send({ organization });
    },
  );

  typed.get(
    '/api/v1/organizations',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['organizations'],
        response: { 200: ListOrganizationsResponseSchema },
      },
    },
    async (request) => ({
      organizations: await listOrganizationsForUser(app.database.db, request.authUser!.id),
    }),
  );

  typed.post(
    '/api/v1/organizations/:organizationId/projects',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['projects'],
        params: z.object({ organizationId: z.string().uuid() }),
        body: CreateProjectRequestSchema,
        response: { 201: CreateProjectResponseSchema },
      },
    },
    async (request, reply) => {
      const project = await createProject(
        app.database.db,
        request.authUser!.id,
        request.params.organizationId,
        {
          name: request.body.name,
          ...(request.body.description !== undefined
            ? { description: request.body.description }
            : {}),
        },
      );
      return reply.status(201).send({ project });
    },
  );

  typed.get(
    '/api/v1/organizations/:organizationId/projects',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['projects'],
        params: z.object({ organizationId: z.string().uuid() }),
        response: { 200: ListProjectsResponseSchema },
      },
    },
    async (request) => ({
      projects: await listProjectsForOrganization(
        app.database.db,
        request.authUser!.id,
        request.params.organizationId,
      ),
    }),
  );

  typed.post(
    '/api/v1/projects/:projectId/workspaces',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ projectId: z.string().uuid() }),
        body: RegisterWorkspaceRequestSchema,
        response: { 201: RegisterWorkspaceResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await registerWorkspace(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
        request.body.name,
      );
      return reply.status(201).send(result);
    },
  );

  typed.get(
    '/api/v1/projects/:projectId/workspaces',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ projectId: z.string().uuid() }),
        response: { 200: ListWorkspacesResponseSchema },
      },
    },
    async (request) => ({
      workspaces: await listWorkspacesForProject(
        app.database.db,
        request.authUser!.id,
        request.params.projectId,
      ),
    }),
  );

  typed.get(
    '/api/v1/workspaces/:workspaceId',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: GetWorkspaceResponseSchema },
      },
    },
    async (request) => ({
      workspace: await getWorkspaceForUser(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
      ),
    }),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/enrollment-codes',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 201: CreateEnrollmentCodeResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await createEnrollmentCode(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
      );
      return reply.status(201).send(result);
    },
  );

  typed.post(
    '/api/v1/workspaces/enroll',
    {
      schema: {
        tags: ['workspaces'],
        body: EnrollWorkspaceRequestSchema,
        response: { 200: EnrollWorkspaceResponseSchema },
      },
    },
    async (request) => enrollWorkspace(app.database.db, request.body.enrollmentCode),
  );

  typed.patch(
    '/api/v1/workspaces/:workspaceId/permissions',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ workspaceId: z.string().uuid() }),
        body: UpdateWorkspacePermissionsRequestSchema,
        response: { 200: UpdateWorkspacePermissionsResponseSchema },
      },
    },
    async (request) => {
      const patch = Object.fromEntries(
        Object.entries(request.body.permissions).filter(([, value]) => value !== undefined),
      ) as {
        shareContext?: boolean;
        shareFiles?: boolean;
        shareCommands?: boolean;
        allowInboundSync?: boolean;
      };
      return {
        workspace: await updateWorkspacePermissions(
          app.database.db,
          request.authUser!.id,
          request.params.workspaceId,
          patch,
        ),
      };
    },
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/disable',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: WorkspaceActionResponseSchema },
      },
    },
    async (request) => ({
      workspace: await disableWorkspace(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
      ),
    }),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/revoke',
    {
      preHandler: requireUserAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: WorkspaceActionResponseSchema },
      },
    },
    async (request) => ({
      workspace: await revokeWorkspace(
        app.database.db,
        request.authUser!.id,
        request.params.workspaceId,
      ),
    }),
  );

  typed.post(
    '/api/v1/workspaces/:workspaceId/heartbeat',
    {
      preHandler: requireWorkspaceAuth,
      schema: {
        tags: ['workspaces'],
        params: z.object({ workspaceId: z.string().uuid() }),
        response: { 200: HeartbeatResponseSchema },
      },
    },
    async (request) => {
      if (!request.workspaceCredential) {
        throw new DomainError('UNAUTHORIZED', 'Missing workspace credential');
      }
      return heartbeatWorkspace(
        app.database.db,
        request.workspaceCredential,
        request.params.workspaceId,
      );
    },
  );
}

import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { ApiConfig } from '@hive/config';
import {
  DemoWorkflowStartRequestSchema,
  DemoWorkflowStartResponseSchema,
  HealthResponseSchema,
  ReadyResponseSchema,
  WorkflowStatusSchema,
  WorkflowStatusResponseSchema,
  type WorkflowStatusResponse,
} from '@hive/contracts';
import { checkDatabaseHealth, createDatabaseClient, type DatabaseClient } from '@hive/database';
import { DomainError, isDomainError } from '@hive/domain';
import { createLogger, createRequestId } from '@hive/observability';
import { WorkflowNotFoundError } from '@temporalio/client';
import { z } from 'zod';
import { registerContextRoutes } from './routes/context.js';
import { registerContextAnswerRoutes } from './routes/context-answer.js';
import { registerContextPlanRoutes } from './routes/context-plan.js';
import { registerContextDraftRoutes } from './routes/context-draft.js';
import { registerTeamRoutes } from './routes/team.js';
import { registerDependencyRoutes } from './routes/dependencies.js';
import { registerContextAssembleRoutes } from './routes/context-assemble.js';
import { registerContextQueryRoutes } from './routes/context-query.js';
import { registerIdentityRoutes } from './routes/identity.js';
import { registerProjectContextRoutes } from './routes/project-context.js';
import { createQueuedTask, findTaskByWorkflowId, updateTaskStatus } from './tasks.js';
import { checkTemporalHealth, createTemporalClient } from './temporal.js';

export interface BuildAppOptions {
  config: ApiConfig;
  database?: DatabaseClient;
}

export async function buildApp(options: BuildAppOptions) {
  const logger = createLogger({
    service: 'hive-api',
    level: options.config.LOG_LEVEL,
  });

  const trustedProxies = options.config.HIVE_TRUST_PROXY_CIDRS?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  const app = Fastify({
    loggerInstance: logger,
    trustProxy: trustedProxies && trustedProxies.length > 0 ? trustedProxies : false,
    genReqId: (req) => createRequestId(req.headers['x-request-id']?.toString()),
    requestIdHeader: 'x-request-id',
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cors, { origin: true });
  await app.register(sensible);
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Hive API',
        description: 'Hive orchestration platform HTTP API',
        version: '0.1.0',
      },
    },
  });
  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });

  const database = options.database ?? createDatabaseClient(options.config.DATABASE_URL);
  app.decorate('database', database);
  app.decorate('config', options.config);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  app.setErrorHandler((error, request, reply) => {
    const isProd = options.config.NODE_ENV === 'production';

    if (isDomainError(error)) {
      const status =
        error.code === 'VALIDATION_ERROR' || error.code === 'INVARIANT_VIOLATION'
          ? 400
          : error.code === 'NOT_FOUND'
            ? 404
            : error.code === 'UNAUTHORIZED'
              ? 401
              : error.code === 'FORBIDDEN'
                ? 403
                : 409;
      return reply.status(status).send({
        error: error.code,
        message: error.message,
        requestId: request.id,
      });
    }

    if (error instanceof z.ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        requestId: request.id,
      });
    }

    const fastifyError = error as { validation?: unknown; statusCode?: number; message?: string };
    if (fastifyError.validation || fastifyError.statusCode === 400) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: fastifyError.message ?? 'Request validation failed',
        requestId: request.id,
      });
    }

    request.log.error({ err: error }, 'Unhandled error');
    const message = error instanceof Error ? error.message : 'Internal server error';
    return reply.status(500).send({
      error: 'INTERNAL_ERROR',
      message: isProd ? 'Internal server error' : message,
      requestId: request.id,
    });
  });

  app.get(
    '/health',
    {
      schema: {
        tags: ['health'],
        response: { 200: HealthResponseSchema },
      },
    },
    async () => ({
      status: 'ok' as const,
      service: 'hive-api',
      timestamp: new Date().toISOString(),
    }),
  );

  app.get(
    '/api/v1/health',
    {
      schema: {
        tags: ['health'],
        response: { 200: HealthResponseSchema },
      },
    },
    async () => ({
      status: 'ok' as const,
      service: 'hive-api',
      timestamp: new Date().toISOString(),
    }),
  );

  app.get(
    '/ready',
    {
      schema: {
        tags: ['health'],
        response: {
          200: ReadyResponseSchema,
          503: ReadyResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const dbHealth = await checkDatabaseHealth(database.sql);
      const temporalHealth = await checkTemporalHealth(options.config);

      const dependencies = [
        {
          name: 'postgresql',
          status: dbHealth.ok ? ('up' as const) : ('down' as const),
          ...(dbHealth.detail ? { detail: dbHealth.detail } : {}),
        },
        {
          name: 'temporal',
          status: temporalHealth.ok ? ('up' as const) : ('down' as const),
          ...(temporalHealth.detail ? { detail: temporalHealth.detail } : {}),
        },
      ];

      const ready = dependencies.every((d) => d.status === 'up');
      const body = {
        status: ready ? ('ready' as const) : ('not_ready' as const),
        service: 'hive-api',
        timestamp: new Date().toISOString(),
        dependencies,
      };

      return reply.status(ready ? 200 : 503).send(body);
    },
  );

  app.post(
    '/api/v1/workflows/demo',
    {
      schema: {
        tags: ['workflows'],
        body: DemoWorkflowStartRequestSchema,
        response: { 202: DemoWorkflowStartResponseSchema },
      },
    },
    async (request, reply) => {
      const workflowId = `demo-${randomUUID()}`;
      const { taskId } = await createQueuedTask({
        db: database.db,
        taskName: request.body.taskName,
        ...(request.body.projectId !== undefined ? { projectId: request.body.projectId } : {}),
        ...(request.body.workspaceId !== undefined
          ? { workspaceId: request.body.workspaceId }
          : {}),
        workflowId,
      });

      try {
        const temporal = await createTemporalClient(options.config);
        const handle = await temporal.workflow.start('demoTaskWorkflow', {
          taskQueue: options.config.TEMPORAL_TASK_QUEUE,
          workflowId,
          args: [{ taskName: request.body.taskName, taskId }],
        });

        await updateTaskStatus({
          db: database.db,
          taskId,
          from: 'queued',
          to: 'running',
          eventType: 'task.running',
          payload: { workflowId, runId: handle.firstExecutionRunId },
        });

        return reply.status(202).send({
          workflowId,
          runId: handle.firstExecutionRunId,
          taskId,
          status: 'queued' as const,
        });
      } catch (error) {
        await updateTaskStatus({
          db: database.db,
          taskId,
          from: 'queued',
          to: 'failed',
          eventType: 'task.failed',
          payload: {
            reason: error instanceof Error ? error.message : 'failed to start workflow',
          },
        });
        throw error;
      }
    },
  );

  app.get(
    '/api/v1/workflows/:workflowId',
    {
      schema: {
        tags: ['workflows'],
        params: z.object({ workflowId: z.string().min(1) }),
        response: { 200: WorkflowStatusResponseSchema },
      },
    },
    async (request): Promise<WorkflowStatusResponse> => {
      const { workflowId } = request.params;
      const task = await findTaskByWorkflowId(database.db, workflowId);
      const temporal = await createTemporalClient(options.config);
      const handle = temporal.workflow.getHandle(workflowId);

      try {
        const description = await handle.describe();
        const statusName = WorkflowStatusSchema.parse(description.status.name);

        let result: { taskName: string; completedAt: string; message: string } | undefined;
        if (statusName === 'COMPLETED') {
          result = (await handle.result()) as {
            taskName: string;
            completedAt: string;
            message: string;
          };

          if (task && task.status === 'running') {
            await updateTaskStatus({
              db: database.db,
              taskId: task.id,
              from: 'running',
              to: 'succeeded',
              eventType: 'task.succeeded',
              payload: { result },
            });
            task.status = 'succeeded';
          }
        }

        if (
          task &&
          task.status === 'running' &&
          (statusName === 'FAILED' || statusName === 'TERMINATED' || statusName === 'TIMED_OUT')
        ) {
          await updateTaskStatus({
            db: database.db,
            taskId: task.id,
            from: 'running',
            to: 'failed',
            eventType: 'task.failed',
            payload: { temporalStatus: statusName },
          });
          task.status = 'failed';
        }

        if (task && task.status === 'running' && statusName === 'CANCELLED') {
          await updateTaskStatus({
            db: database.db,
            taskId: task.id,
            from: 'running',
            to: 'cancelled',
            eventType: 'task.cancelled',
            payload: { temporalStatus: statusName },
          });
          task.status = 'cancelled';
        }

        const response: WorkflowStatusResponse = {
          workflowId,
          status: statusName,
        };
        if (description.runId) {
          response.runId = description.runId;
        }
        if (result) {
          response.result = result;
        }
        if (task) {
          response.taskId = task.id;
          response.taskStatus = task.status;
        }
        return response;
      } catch (error) {
        if (error instanceof WorkflowNotFoundError) {
          throw new DomainError('NOT_FOUND', `Workflow ${workflowId} not found`);
        }
        throw error;
      }
    },
  );

  // Fastify ZodTypeProvider instance is structurally compatible at runtime.
  await registerIdentityRoutes(app as unknown as Parameters<typeof registerIdentityRoutes>[0]);
  await registerContextRoutes(app as unknown as Parameters<typeof registerContextRoutes>[0]);
  await registerProjectContextRoutes(
    app as unknown as Parameters<typeof registerProjectContextRoutes>[0],
  );
  await registerContextQueryRoutes(
    app as unknown as Parameters<typeof registerContextQueryRoutes>[0],
  );
  await registerContextAssembleRoutes(
    app as unknown as Parameters<typeof registerContextAssembleRoutes>[0],
  );
  await registerContextAnswerRoutes(
    app as unknown as Parameters<typeof registerContextAnswerRoutes>[0],
  );
  await registerContextPlanRoutes(
    app as unknown as Parameters<typeof registerContextPlanRoutes>[0],
  );
  await registerContextDraftRoutes(
    app as unknown as Parameters<typeof registerContextDraftRoutes>[0],
  );
  await registerTeamRoutes(app as unknown as Parameters<typeof registerTeamRoutes>[0]);
  await registerDependencyRoutes(app as unknown as Parameters<typeof registerDependencyRoutes>[0]);

  app.addHook('onClose', async () => {
    await database.close();
  });

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    database: DatabaseClient;
    config: ApiConfig;
  }
}

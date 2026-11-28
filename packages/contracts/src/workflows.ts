import { z } from 'zod';

export const DemoWorkflowStartRequestSchema = z.object({
  taskName: z.string().trim().min(1).max(200),
  projectId: z.string().uuid().optional(),
  workspaceId: z.string().uuid().optional(),
});

export type DemoWorkflowStartRequest = z.infer<typeof DemoWorkflowStartRequestSchema>;

export const DemoWorkflowStartResponseSchema = z.object({
  workflowId: z.string().min(1),
  runId: z.string().min(1),
  taskId: z.string().uuid(),
  status: z.literal('queued'),
});

export type DemoWorkflowStartResponse = z.infer<typeof DemoWorkflowStartResponseSchema>;

export const WorkflowStatusSchema = z.enum([
  'UNSPECIFIED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TERMINATED',
  'CONTINUED_AS_NEW',
  'TIMED_OUT',
  'PAUSED',
  'UNKNOWN',
]);

export const DemoWorkflowResultSchema = z.object({
  taskName: z.string(),
  completedAt: z.string().datetime(),
  message: z.string(),
});

export const WorkflowStatusResponseSchema = z.object({
  workflowId: z.string(),
  runId: z.string().optional(),
  status: WorkflowStatusSchema,
  result: DemoWorkflowResultSchema.optional(),
  taskId: z.string().uuid().optional(),
  taskStatus: z.enum(['draft', 'queued', 'running', 'succeeded', 'failed', 'cancelled']).optional(),
});

export type WorkflowStatusResponse = z.infer<typeof WorkflowStatusResponseSchema>;

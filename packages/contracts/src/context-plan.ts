import { z } from 'zod';
import {
  ProjectContextAssembleRequestSchema,
  WorkspaceContextAssembleRequestSchema,
} from './context-pack.js';

export const CONTEXT_PLAN_SCHEMA_VERSION = 'context_plan.v1' as const;

export const PlanCapabilityNameSchema = z.enum(['draft_summary', 'draft_issue']);
export const PlanRiskSchema = z.enum(['low', 'medium', 'high']);

export const ContextPlanStepSchema = z.object({
  stepId: z.string().regex(/^[a-z0-9-]{1,40}$/),
  title: z.string().min(1).max(120),
  capability: PlanCapabilityNameSchema,
  dependsOn: z.array(z.string()).max(8),
  risk: PlanRiskSchema,
  acceptanceCheck: z.string().min(1).max(240),
  contextItemIds: z.array(z.string().uuid()).min(1).max(10),
});

export const ContextPlanResponseSchema = z.object({
  id: z.string().uuid(),
  schemaVersion: z.literal(CONTEXT_PLAN_SCHEMA_VERSION),
  status: z.enum(['proposed', 'uncertain']),
  goal: z.string().min(1).max(500),
  risk: PlanRiskSchema,
  steps: z.array(ContextPlanStepSchema).max(8),
});

export const ProjectContextPlanRequestSchema = ProjectContextAssembleRequestSchema.extend({
  question: z.string().trim().min(1).max(500),
});

export const WorkspaceContextPlanRequestSchema = WorkspaceContextAssembleRequestSchema.extend({
  question: z.string().trim().min(1).max(500),
});

export type ContextPlanResponse = z.infer<typeof ContextPlanResponseSchema>;
export type ProjectContextPlanRequest = z.infer<typeof ProjectContextPlanRequestSchema>;
export type WorkspaceContextPlanRequest = z.infer<typeof WorkspaceContextPlanRequestSchema>;

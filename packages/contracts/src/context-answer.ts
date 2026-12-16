import { z } from 'zod';
import {
  ProjectContextAssembleRequestSchema,
  WorkspaceContextAssembleRequestSchema,
} from './context-pack.js';

export const CONTEXT_ANSWER_SCHEMA_VERSION = 'context_answer.v1' as const;

export const ContextAnswerClaimSchema = z.object({
  status: z.enum(['supported', 'unsupported']),
  contextItemId: z.string().uuid().optional(),
  text: z.string().max(240),
});

export const ContextAnswerResponseSchema = z.object({
  schemaVersion: z.literal(CONTEXT_ANSWER_SCHEMA_VERSION),
  status: z.enum(['no_model_configured', 'answered', 'uncertain']),
  answer: z.string().max(2_000),
  claims: z.array(ContextAnswerClaimSchema).max(10),
});

export const ProjectContextAnswerRequestSchema = ProjectContextAssembleRequestSchema.extend({
  question: z.string().trim().min(1).max(500),
});

export const WorkspaceContextAnswerRequestSchema = WorkspaceContextAssembleRequestSchema.extend({
  question: z.string().trim().min(1).max(500),
});

export type ContextAnswerResponse = z.infer<typeof ContextAnswerResponseSchema>;
export type ProjectContextAnswerRequest = z.infer<typeof ProjectContextAnswerRequestSchema>;
export type WorkspaceContextAnswerRequest = z.infer<typeof WorkspaceContextAnswerRequestSchema>;

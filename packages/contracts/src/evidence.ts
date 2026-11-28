import { z } from 'zod';
import { ContextItemTypeSchema } from './context.js';
import { LexicalMatchReasonSchema, SearchCorpusSchema } from './retrieval.js';

/** Versioned evidence contract identifier. */
export const CONTEXT_EVIDENCE_SCHEMA_VERSION = 'context_evidence.v1' as const;

export const ContextEvidenceScopeSchema = SearchCorpusSchema;

export const ContextEvidenceRefSchema = z.object({
  contextItemId: z.string().uuid(),
  scope: ContextEvidenceScopeSchema,
  shareId: z.string().uuid().optional(),
});

export const ContextEvidenceProvenanceSchema = z.object({
  projectId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  workspaceName: z.string(),
  itemType: ContextItemTypeSchema,
  relativePath: z.string().nullable(),
  contentHash: z.string(),
});

export const ContextEvidenceRetrievalSchema = z.object({
  score: z.number().int().nonnegative(),
  matchReasons: z.array(LexicalMatchReasonSchema),
});

export const ContextEvidenceSchema = z.object({
  type: z.literal('context_item'),
  evidenceRef: ContextEvidenceRefSchema,
  provenance: ContextEvidenceProvenanceSchema,
  title: z.string().nullable(),
  snippet: z.string().nullable().optional(),
  retrieval: ContextEvidenceRetrievalSchema,
});

export const ContextQueryFiltersSchema = z.object({
  itemType: ContextItemTypeSchema.optional(),
  sourceWorkspaceId: z.string().uuid().optional(),
});

export const ContextQueryRequestSchema = z.object({
  query: z.string().max(200),
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().min(0).max(10_000).default(0),
  filters: ContextQueryFiltersSchema.optional(),
});

/**
 * Completeness is always a bounded candidate window under M4.
 * Do not invent a truncated boolean when M4 cannot establish it.
 */
export const ContextQueryBoundsSchema = z.object({
  candidateCap: z.literal(5000),
  maxQueryLength: z.literal(200),
  maxLimit: z.literal(50),
  maxSnippetLength: z.literal(240),
  completeness: z.literal('bounded_candidate_window'),
});

export const ContextQueryResponseSchema = z.object({
  schemaVersion: z.literal(CONTEXT_EVIDENCE_SCHEMA_VERSION),
  evidence: z.array(ContextEvidenceSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  normalizedQuery: z.string(),
  tokenCount: z.number().int().nonnegative(),
  bounds: ContextQueryBoundsSchema,
});

export type ContextEvidence = z.infer<typeof ContextEvidenceSchema>;
export type ContextQueryRequest = z.infer<typeof ContextQueryRequestSchema>;
export type ContextQueryResponse = z.infer<typeof ContextQueryResponseSchema>;

import { z } from 'zod';
import { ContextItemTypeSchema } from './context.js';

export const LexicalMatchReasonSchema = z.enum([
  'exact_phrase_title',
  'exact_phrase_body',
  'term_title',
  'term_body',
  'term_frequency_body',
]);

export const SearchCorpusSchema = z.enum(['project_shared', 'workspace_local']);

export const ContextSearchQuerySchema = z.object({
  q: z.string().max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  itemType: ContextItemTypeSchema.optional(),
  sourceWorkspaceId: z.string().uuid().optional(),
});

export const ContextSearchResultSchema = z.object({
  contextItemId: z.string().uuid(),
  shareId: z.string().uuid().optional(),
  projectId: z.string().uuid(),
  sourceWorkspaceId: z.string().uuid(),
  sourceWorkspaceName: z.string(),
  itemType: ContextItemTypeSchema,
  relativePath: z.string().nullable(),
  contentHash: z.string(),
  corpus: SearchCorpusSchema,
  score: z.number().int().nonnegative(),
  matchReasons: z.array(LexicalMatchReasonSchema),
  snippet: z.string().nullable().optional(),
});

export const ContextSearchResponseSchema = z.object({
  results: z.array(ContextSearchResultSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  normalizedQuery: z.string(),
  tokenCount: z.number().int().nonnegative(),
});

export type ContextSearchQuery = z.infer<typeof ContextSearchQuerySchema>;
export type ContextSearchResult = z.infer<typeof ContextSearchResultSchema>;
export type ContextSearchResponse = z.infer<typeof ContextSearchResponseSchema>;

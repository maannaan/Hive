import type { Database } from '@hive/database';
import {
  CONTEXT_EVIDENCE_SCHEMA_VERSION,
  CONTEXT_QUERY_BOUNDS,
  mapSearchResultsToEvidence,
  type ContextItemType,
} from '@hive/domain';
import {
  assertSearchQueryPresent,
  searchProjectSharedContext,
  searchWorkspaceLocalContext,
} from './retrieval.js';

type QueryInput = {
  query: string;
  limit: number;
  offset: number;
  filters?: {
    itemType?: ContextItemType;
    sourceWorkspaceId?: string;
  };
};

function toSearchFilters(input: QueryInput) {
  return {
    q: input.query,
    limit: input.limit,
    offset: input.offset,
    ...(input.filters?.itemType ? { itemType: input.filters.itemType } : {}),
    ...(input.filters?.sourceWorkspaceId
      ? { sourceWorkspaceId: input.filters.sourceWorkspaceId }
      : {}),
  };
}

function toEvidenceResponse(search: Awaited<ReturnType<typeof searchProjectSharedContext>>) {
  return {
    schemaVersion: CONTEXT_EVIDENCE_SCHEMA_VERSION,
    evidence: mapSearchResultsToEvidence(
      search.results.map((hit) => ({
        contextItemId: hit.contextItemId,
        ...(hit.shareId ? { shareId: hit.shareId } : {}),
        projectId: hit.projectId,
        sourceWorkspaceId: hit.sourceWorkspaceId,
        sourceWorkspaceName: hit.sourceWorkspaceName,
        itemType: hit.itemType,
        relativePath: hit.relativePath,
        contentHash: hit.contentHash,
        corpus: hit.corpus,
        score: hit.score,
        matchReasons: hit.matchReasons,
        ...(hit.snippet !== undefined ? { snippet: hit.snippet } : {}),
      })),
    ),
    total: search.total,
    limit: search.limit,
    offset: search.offset,
    normalizedQuery: search.normalizedQuery,
    tokenCount: search.tokenCount,
    bounds: {
      candidateCap: 5000 as const,
      maxQueryLength: 200 as const,
      maxLimit: 50 as const,
      maxSnippetLength: 240 as const,
      completeness: 'bounded_candidate_window' as const,
    },
  };
}

/**
 * Project-scoped context query → typed evidence.
 * Authorization and eligibility are entirely delegated to M4 retrieval.
 */
export async function queryProjectContextEvidence(
  db: Database,
  userId: string,
  projectId: string,
  input: QueryInput,
) {
  assertSearchQueryPresent(input.query);
  const search = await searchProjectSharedContext(db, userId, projectId, toSearchFilters(input));
  return toEvidenceResponse(search);
}

/**
 * Workspace-scoped context query → typed evidence.
 * Authorization and eligibility are entirely delegated to M4 retrieval.
 */
export async function queryWorkspaceContextEvidence(
  db: Database,
  userId: string,
  workspaceId: string,
  input: QueryInput,
) {
  assertSearchQueryPresent(input.query);
  const search = await searchWorkspaceLocalContext(db, userId, workspaceId, toSearchFilters(input));
  return toEvidenceResponse(search);
}

/** Exported for tests documenting bounds; mirrors domain constants. */
export const CONTEXT_QUERY_BOUNDS_METADATA = CONTEXT_QUERY_BOUNDS;

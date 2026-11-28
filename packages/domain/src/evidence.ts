import {
  MAX_SEARCH_CANDIDATES,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_QUERY_LENGTH,
  MAX_SEARCH_SNIPPET_LENGTH,
} from './retrieval.js';
import type { ContextItemType } from './context.js';
import type { LexicalMatchReason } from './retrieval.js';

export const CONTEXT_EVIDENCE_SCHEMA_VERSION = 'context_evidence.v1' as const;

export type ContextEvidenceScope = 'project_shared' | 'workspace_local';

/** Authorized M4 search hit fields used for evidence mapping. */
export type SearchHitForEvidence = {
  contextItemId: string;
  shareId?: string;
  projectId: string;
  sourceWorkspaceId: string;
  sourceWorkspaceName: string;
  itemType: ContextItemType;
  relativePath: string | null;
  contentHash: string;
  corpus: ContextEvidenceScope;
  score: number;
  matchReasons: LexicalMatchReason[];
  snippet?: string | null;
};

export type ContextEvidence = {
  type: 'context_item';
  evidenceRef: {
    contextItemId: string;
    scope: ContextEvidenceScope;
    shareId?: string;
  };
  provenance: {
    projectId: string;
    workspaceId: string;
    workspaceName: string;
    itemType: ContextItemType;
    relativePath: string | null;
    contentHash: string;
  };
  title: string | null;
  snippet?: string | null;
  retrieval: {
    score: number;
    matchReasons: LexicalMatchReason[];
  };
};

export const CONTEXT_QUERY_BOUNDS = {
  candidateCap: MAX_SEARCH_CANDIDATES,
  maxQueryLength: MAX_SEARCH_QUERY_LENGTH,
  maxLimit: MAX_SEARCH_LIMIT,
  maxSnippetLength: MAX_SEARCH_SNIPPET_LENGTH,
  completeness: 'bounded_candidate_window' as const,
};

/**
 * Deterministic map from an authorized M4 search hit to typed evidence.
 * Does not reinterpret content, invent provenance, or amplify exposure.
 */
export function mapSearchHitToEvidence(hit: SearchHitForEvidence): ContextEvidence {
  const evidence: ContextEvidence = {
    type: 'context_item',
    evidenceRef: {
      contextItemId: hit.contextItemId,
      scope: hit.corpus,
      ...(hit.shareId ? { shareId: hit.shareId } : {}),
    },
    provenance: {
      projectId: hit.projectId,
      workspaceId: hit.sourceWorkspaceId,
      workspaceName: hit.sourceWorkspaceName,
      itemType: hit.itemType,
      relativePath: hit.relativePath,
      contentHash: hit.contentHash,
    },
    title: hit.relativePath,
    retrieval: {
      score: hit.score,
      matchReasons: [...hit.matchReasons] as LexicalMatchReason[],
    },
  };
  if (hit.snippet !== undefined) {
    evidence.snippet = hit.snippet;
  }
  return evidence;
}

/**
 * Map M4 results to evidence, preserving order.
 * Duplicate `contextItemId` values: keep the first occurrence (documented rule).
 */
export function mapSearchResultsToEvidence(hits: SearchHitForEvidence[]): ContextEvidence[] {
  const seen = new Set<string>();
  const evidence: ContextEvidence[] = [];
  for (const hit of hits) {
    if (seen.has(hit.contextItemId)) continue;
    seen.add(hit.contextItemId);
    evidence.push(mapSearchHitToEvidence(hit));
  }
  return evidence;
}

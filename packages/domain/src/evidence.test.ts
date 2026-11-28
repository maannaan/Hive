import { describe, expect, it } from 'vitest';
import {
  CONTEXT_EVIDENCE_SCHEMA_VERSION,
  CONTEXT_QUERY_BOUNDS,
  mapSearchHitToEvidence,
  mapSearchResultsToEvidence,
  type SearchHitForEvidence,
} from './evidence.js';

const baseHit: SearchHitForEvidence = {
  contextItemId: '11111111-1111-4111-8111-111111111111',
  shareId: '22222222-2222-4222-8222-222222222222',
  projectId: '33333333-3333-4333-8333-333333333333',
  sourceWorkspaceId: '44444444-4444-4444-8444-444444444444',
  sourceWorkspaceName: 'Frontend',
  itemType: 'document',
  relativePath: 'docs/runbook.md',
  contentHash: 'abc123',
  corpus: 'project_shared',
  score: 120,
  matchReasons: ['exact_phrase_title', 'term_body'],
  snippet: 'nginx deployment',
};

describe('mapSearchHitToEvidence', () => {
  it('preserves provenance, score, and reasons without fabrication', () => {
    const evidence = mapSearchHitToEvidence(baseHit);
    expect(evidence.type).toBe('context_item');
    expect(evidence.evidenceRef).toEqual({
      contextItemId: baseHit.contextItemId,
      scope: 'project_shared',
      shareId: baseHit.shareId,
    });
    expect(evidence.provenance.workspaceId).toBe(baseHit.sourceWorkspaceId);
    expect(evidence.provenance.projectId).toBe(baseHit.projectId);
    expect(evidence.title).toBe('docs/runbook.md');
    expect(evidence.snippet).toBe('nginx deployment');
    expect(evidence.retrieval).toEqual({
      score: 120,
      matchReasons: ['exact_phrase_title', 'term_body'],
    });
  });

  it('omits shareId for workspace_local corpus', () => {
    const { shareId: _shareId, ...withoutShare } = baseHit;
    const evidence = mapSearchHitToEvidence({
      ...withoutShare,
      corpus: 'workspace_local',
    });
    expect(evidence.evidenceRef.shareId).toBeUndefined();
    expect(evidence.evidenceRef.scope).toBe('workspace_local');
  });

  it('is deterministic for identical inputs', () => {
    expect(mapSearchHitToEvidence(baseHit)).toEqual(mapSearchHitToEvidence(baseHit));
  });
});

describe('mapSearchResultsToEvidence', () => {
  it('keeps the first duplicate contextItemId', () => {
    const duplicate: SearchHitForEvidence = {
      ...baseHit,
      score: 1,
      matchReasons: ['term_body'],
    };
    const mapped = mapSearchResultsToEvidence([baseHit, duplicate]);
    expect(mapped).toHaveLength(1);
    expect(mapped[0]?.retrieval.score).toBe(120);
  });
});

describe('bounds metadata', () => {
  it('documents the M4 candidate cap without claiming global completeness', () => {
    expect(CONTEXT_QUERY_BOUNDS.candidateCap).toBe(5000);
    expect(CONTEXT_QUERY_BOUNDS.completeness).toBe('bounded_candidate_window');
    expect(CONTEXT_EVIDENCE_SCHEMA_VERSION).toBe('context_evidence.v1');
  });
});

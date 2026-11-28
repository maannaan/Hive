import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { projectContextShares, workspaceContextItems, workspaces } from '@hive/database';
import {
  buildSearchSnippet,
  canExposeSharedContent,
  compareSearchResults,
  DomainError,
  isShareDiscoverable,
  MAX_SEARCH_BODY_CHARS,
  MAX_SEARCH_CANDIDATES,
  normalizeSearchQuery,
  normalizeWorkspacePermissions,
  scoreLexicalMatch,
  truncateSearchBody,
  type ContextItemType,
  type LexicalMatchReason,
} from '@hive/domain';
import { requireProjectAccess, requireWorkspaceAccess } from './authorization.js';

type SearchFilters = {
  q: string;
  limit: number;
  offset: number;
  itemType?: ContextItemType;
  sourceWorkspaceId?: string;
};

type RankedHit = {
  stableId: string;
  score: number;
  matchReasons: LexicalMatchReason[];
  contextItemId: string;
  shareId?: string;
  projectId: string;
  sourceWorkspaceId: string;
  sourceWorkspaceName: string;
  itemType: ContextItemType;
  relativePath: string | null;
  contentHash: string;
  corpus: 'project_shared' | 'workspace_local';
  snippet: string | null;
};

function applyFilters<T extends { itemType: string; sourceWorkspaceId: string }>(
  rows: T[],
  filters: SearchFilters,
): T[] {
  return rows.filter((row) => {
    if (filters.itemType && row.itemType !== filters.itemType) return false;
    if (filters.sourceWorkspaceId && row.sourceWorkspaceId !== filters.sourceWorkspaceId) {
      return false;
    }
    return true;
  });
}

function paginateHits(hits: RankedHit[], limit: number, offset: number) {
  const total = hits.length;
  const page = hits.slice(offset, offset + limit);
  return {
    results: page.map((hit) => ({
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
    total,
    limit,
    offset,
  };
}

function bodyPreviewSql() {
  return sql<string | null>`left(${workspaceContextItems.contentText}, ${MAX_SEARCH_BODY_CHARS})`;
}

/**
 * Lexical search over eligible project-shared context only.
 * Does not expose private workspace-local items merely because the caller is a project member.
 */
export async function searchProjectSharedContext(
  db: Database,
  userId: string,
  projectId: string,
  filters: SearchFilters,
) {
  await requireProjectAccess(db, userId, projectId);
  const normalized = normalizeSearchQuery(filters.q);

  // Prefilter lifecycle columns in SQL; shareToProject still re-checked in JS.
  // Body is truncated at the database to bound transfer size.
  const rows = await db
    .select({
      shareId: projectContextShares.id,
      shareStatus: projectContextShares.status,
      shareUserRemovedAt: projectContextShares.userRemovedAt,
      shareProjectId: projectContextShares.projectId,
      shareItemType: projectContextShares.itemType,
      shareRelativePath: projectContextShares.relativePath,
      shareSourceItemKey: projectContextShares.sourceItemKey,
      shareContentHash: projectContextShares.contentHash,
      shareSourceWorkspaceId: projectContextShares.sourceWorkspaceId,
      itemId: workspaceContextItems.id,
      itemStatus: workspaceContextItems.status,
      itemType: workspaceContextItems.itemType,
      bodyPreview: bodyPreviewSql(),
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      workspaceStatus: workspaces.status,
      workspacePermissions: workspaces.permissions,
    })
    .from(projectContextShares)
    .innerJoin(
      workspaceContextItems,
      eq(workspaceContextItems.id, projectContextShares.sourceContextItemId),
    )
    .innerJoin(workspaces, eq(workspaces.id, projectContextShares.sourceWorkspaceId))
    .where(
      and(
        eq(projectContextShares.projectId, projectId),
        eq(projectContextShares.status, 'active'),
        isNull(projectContextShares.userRemovedAt),
        eq(workspaceContextItems.status, 'active'),
        eq(workspaces.status, 'active'),
      ),
    )
    .orderBy(asc(workspaceContextItems.id))
    .limit(MAX_SEARCH_CANDIDATES);

  const eligible = rows.filter((row) =>
    isShareDiscoverable({
      shareStatus: row.shareStatus,
      sourceItemStatus: row.itemStatus,
      workspaceStatus: row.workspaceStatus,
      workspacePermissions: normalizeWorkspacePermissions(row.workspacePermissions),
      userRemovedAt: row.shareUserRemovedAt,
    }),
  );

  const filtered = applyFilters(
    eligible.map((row) => ({
      row,
      itemType: row.shareItemType,
      sourceWorkspaceId: row.shareSourceWorkspaceId,
    })),
    filters,
  );

  const hits: RankedHit[] = [];
  for (const { row } of filtered) {
    const permissions = normalizeWorkspacePermissions(row.workspacePermissions);
    const expose = canExposeSharedContent(row.itemType as ContextItemType, permissions);
    // Do not score non-exposable bodies — result presence would leak term matches.
    const body = expose ? truncateSearchBody(row.bodyPreview) : null;
    const title = row.shareRelativePath ?? row.shareSourceItemKey;
    const scored = scoreLexicalMatch({
      title,
      body,
      phrase: normalized.phrase,
      tokens: normalized.tokens,
    });
    if (scored.score <= 0) continue;

    const snippet = expose ? buildSearchSnippet(body, normalized.phrase) : null;

    hits.push({
      stableId: row.itemId,
      score: scored.score,
      matchReasons: scored.matchReasons,
      contextItemId: row.itemId,
      shareId: row.shareId,
      projectId: row.shareProjectId,
      sourceWorkspaceId: row.workspaceId,
      sourceWorkspaceName: row.workspaceName,
      itemType: row.shareItemType as ContextItemType,
      relativePath: row.shareRelativePath,
      contentHash: row.shareContentHash,
      corpus: 'project_shared',
      snippet,
    });
  }

  hits.sort(compareSearchResults);

  return {
    ...paginateHits(hits, filters.limit, filters.offset),
    normalizedQuery: normalized.phrase,
    tokenCount: normalized.tokens.length,
  };
}

/**
 * Lexical search over active workspace-local context for callers with workspace access.
 * Inactive/disconnected workspaces yield no results (FORBIDDEN if no access; empty if inactive).
 */
export async function searchWorkspaceLocalContext(
  db: Database,
  userId: string,
  workspaceId: string,
  filters: SearchFilters,
) {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);
  const normalized = normalizeSearchQuery(filters.q);

  if (access.workspace.status !== 'active') {
    return {
      results: [],
      total: 0,
      limit: filters.limit,
      offset: filters.offset,
      normalizedQuery: normalized.phrase,
      tokenCount: normalized.tokens.length,
    };
  }

  const rows = await db
    .select({
      id: workspaceContextItems.id,
      projectId: workspaceContextItems.projectId,
      workspaceId: workspaceContextItems.workspaceId,
      itemType: workspaceContextItems.itemType,
      relativePath: workspaceContextItems.relativePath,
      itemKey: workspaceContextItems.itemKey,
      contentHash: workspaceContextItems.contentHash,
      bodyPreview: bodyPreviewSql(),
    })
    .from(workspaceContextItems)
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    )
    .orderBy(asc(workspaceContextItems.id))
    .limit(MAX_SEARCH_CANDIDATES);

  const filtered = applyFilters(
    rows.map((item) => ({
      item,
      itemType: item.itemType,
      sourceWorkspaceId: item.workspaceId,
    })),
    filters,
  );

  const permissions = normalizeWorkspacePermissions(access.workspace.permissions);
  const hits: RankedHit[] = [];

  for (const { item } of filtered) {
    const expose = canExposeSharedContent(item.itemType as ContextItemType, permissions);
    const body = expose ? truncateSearchBody(item.bodyPreview) : null;
    const title = item.relativePath ?? item.itemKey;
    const scored = scoreLexicalMatch({
      title,
      body,
      phrase: normalized.phrase,
      tokens: normalized.tokens,
    });
    if (scored.score <= 0) continue;

    const snippet = expose ? buildSearchSnippet(body, normalized.phrase) : null;

    hits.push({
      stableId: item.id,
      score: scored.score,
      matchReasons: scored.matchReasons,
      contextItemId: item.id,
      projectId: item.projectId,
      sourceWorkspaceId: access.workspace.id,
      sourceWorkspaceName: access.workspace.name,
      itemType: item.itemType as ContextItemType,
      relativePath: item.relativePath,
      contentHash: item.contentHash,
      corpus: 'workspace_local',
      snippet,
    });
  }

  hits.sort(compareSearchResults);

  return {
    ...paginateHits(hits, filters.limit, filters.offset),
    normalizedQuery: normalized.phrase,
    tokenCount: normalized.tokens.length,
  };
}

/** Validate query after Zod parse — catch empty-after-trim that Zod max alone allows. */
export function assertSearchQueryPresent(q: string): void {
  if (!q.trim()) {
    throw new DomainError('VALIDATION_ERROR', 'Search query must not be empty');
  }
}

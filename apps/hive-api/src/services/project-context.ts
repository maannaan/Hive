import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { projectContextShares, workspaceContextItems, workspaces } from '@hive/database';
import {
  canExposeSharedContent,
  DomainError,
  isShareDiscoverable,
  normalizeWorkspacePermissions,
  type ContextItemType,
  type ProjectShareStatus,
} from '@hive/domain';
import { requireProjectAccess, requireProjectWriteAccess } from './authorization.js';
import { writeAuditEvent } from './audit.js';

type SourceItem = typeof workspaceContextItems.$inferSelect;
type ShareRow = typeof projectContextShares.$inferSelect;

async function upsertShareForItem(
  db: Database,
  item: SourceItem,
  shareToProject: boolean,
  options: { resurrectLifecycleRemoved?: boolean } = {},
) {
  if (!shareToProject || item.status !== 'active') {
    await markSharesForItems(db, [item.id], 'removed');
    return;
  }

  const existing = await db
    .select()
    .from(projectContextShares)
    .where(
      and(
        eq(projectContextShares.projectId, item.projectId),
        eq(projectContextShares.sourceContextItemId, item.id),
      ),
    )
    .limit(1);

  const now = new Date();
  const row = existing[0];
  if (row) {
    // Sticky user opt-out: never auto-activate via sync or shareToProject toggle.
    if (row.userRemovedAt) {
      return;
    }
    // Lifecycle-removed (clear/delete) may be restored by sync when allowed.
    if (row.status === 'removed' && !options.resurrectLifecycleRemoved) {
      return;
    }
    await db
      .update(projectContextShares)
      .set({
        itemType: item.itemType,
        sourceItemKey: item.itemKey,
        relativePath: item.relativePath,
        contentHash: item.contentHash,
        status: 'active',
        userRemovedAt: null,
        updatedAt: now,
      })
      .where(eq(projectContextShares.id, row.id));
    return;
  }

  await db.insert(projectContextShares).values({
    organizationId: item.organizationId,
    projectId: item.projectId,
    sourceWorkspaceId: item.workspaceId,
    sourceContextItemId: item.id,
    itemType: item.itemType,
    sourceItemKey: item.itemKey,
    relativePath: item.relativePath,
    contentHash: item.contentHash,
    status: 'active',
    userRemovedAt: null,
    createdAt: now,
    updatedAt: now,
  });
}

export async function syncProjectSharesForWorkspace(
  db: Database,
  workspaceId: string,
  permissions: { shareToProject: boolean },
  options: { resurrectLifecycleRemoved?: boolean } = {},
) {
  const items = await db
    .select()
    .from(workspaceContextItems)
    .where(eq(workspaceContextItems.workspaceId, workspaceId));

  if (!permissions.shareToProject) {
    await markSharesForWorkspace(db, workspaceId, 'removed');
    return;
  }

  for (const item of items) {
    if (item.status !== 'active') {
      await markSharesForItems(db, [item.id], 'removed');
      continue;
    }
    await upsertShareForItem(db, item, true, options);
  }
}

export async function refreshShareForContextItem(db: Database, item: SourceItem) {
  const ws = await db.select().from(workspaces).where(eq(workspaces.id, item.workspaceId)).limit(1);
  const workspace = ws[0];
  if (!workspace) return;
  const permissions = normalizeWorkspacePermissions(workspace.permissions);
  // Sync may restore lifecycle-removed shares, but never user opt-outs.
  await upsertShareForItem(db, item, permissions.shareToProject, {
    resurrectLifecycleRemoved: true,
  });
}

export async function markSharesForItems(
  db: Database,
  itemIds: string[],
  status: ProjectShareStatus,
) {
  if (itemIds.length === 0) return;
  // Lifecycle transitions do not clear userRemovedAt (sticky opt-out preserved).
  await db
    .update(projectContextShares)
    .set({ status, updatedAt: new Date() })
    .where(
      and(
        inArray(projectContextShares.sourceContextItemId, itemIds),
        eq(projectContextShares.status, 'active'),
      ),
    );
}

export async function markSharesForWorkspace(
  db: Database,
  workspaceId: string,
  status: ProjectShareStatus,
) {
  const fromStatuses: ProjectShareStatus[] =
    status === 'stale' ? ['active'] : status === 'removed' ? ['active', 'stale'] : ['active'];
  await db
    .update(projectContextShares)
    .set({ status, updatedAt: new Date() })
    .where(
      and(
        eq(projectContextShares.sourceWorkspaceId, workspaceId),
        inArray(projectContextShares.status, fromStatuses),
      ),
    );
}

function serializeShare(input: {
  share: ShareRow;
  workspaceName: string;
  workspaceStatus: (typeof workspaces.$inferSelect)['status'];
  contentText?: string | null;
}) {
  return {
    id: input.share.id,
    projectId: input.share.projectId,
    organizationId: input.share.organizationId,
    sourceWorkspaceId: input.share.sourceWorkspaceId,
    sourceWorkspaceName: input.workspaceName,
    sourceWorkspaceStatus: input.workspaceStatus,
    sourceContextItemId: input.share.sourceContextItemId,
    itemType: input.share.itemType as ContextItemType,
    sourceItemKey: input.share.sourceItemKey,
    relativePath: input.share.relativePath,
    contentHash: input.share.contentHash,
    status: input.share.status,
    createdAt: input.share.createdAt.toISOString(),
    updatedAt: input.share.updatedAt.toISOString(),
    ...(input.contentText !== undefined ? { contentText: input.contentText } : {}),
  };
}

function isRowDiscoverable(row: {
  share: ShareRow;
  item: SourceItem;
  workspace: typeof workspaces.$inferSelect;
}): boolean {
  return isShareDiscoverable({
    shareStatus: row.share.status,
    sourceItemStatus: row.item.status,
    workspaceStatus: row.workspace.status,
    workspacePermissions: normalizeWorkspacePermissions(row.workspace.permissions),
    userRemovedAt: row.share.userRemovedAt,
  });
}

export async function listSharedProjectContext(
  db: Database,
  userId: string,
  projectId: string,
  query: { limit: number; offset: number },
) {
  await requireProjectAccess(db, userId, projectId);

  // Load project shares, filter to eligible, then paginate — total is eligible count only.
  const rows = await db
    .select({
      share: projectContextShares,
      item: workspaceContextItems,
      workspace: workspaces,
    })
    .from(projectContextShares)
    .innerJoin(
      workspaceContextItems,
      eq(workspaceContextItems.id, projectContextShares.sourceContextItemId),
    )
    .innerJoin(workspaces, eq(workspaces.id, projectContextShares.sourceWorkspaceId))
    .where(eq(projectContextShares.projectId, projectId))
    .orderBy(asc(projectContextShares.createdAt), asc(projectContextShares.id));

  const discoverable = rows.filter(isRowDiscoverable);
  const total = discoverable.length;
  const page = discoverable.slice(query.offset, query.offset + query.limit);

  return {
    items: page.map((row) =>
      serializeShare({
        share: row.share,
        workspaceName: row.workspace.name,
        workspaceStatus: row.workspace.status,
      }),
    ),
    total,
    limit: query.limit,
    offset: query.offset,
  };
}

export async function getSharedProjectContext(
  db: Database,
  userId: string,
  projectId: string,
  shareId: string,
) {
  await requireProjectAccess(db, userId, projectId);

  const rows = await db
    .select({
      share: projectContextShares,
      item: workspaceContextItems,
      workspace: workspaces,
    })
    .from(projectContextShares)
    .innerJoin(
      workspaceContextItems,
      eq(workspaceContextItems.id, projectContextShares.sourceContextItemId),
    )
    .innerJoin(workspaces, eq(workspaces.id, projectContextShares.sourceWorkspaceId))
    .where(and(eq(projectContextShares.id, shareId), eq(projectContextShares.projectId, projectId)))
    .limit(1);

  const row = rows[0];
  if (!row || !isRowDiscoverable(row)) {
    throw new DomainError('NOT_FOUND', 'Shared project context not found');
  }

  const permissions = normalizeWorkspacePermissions(row.workspace.permissions);
  const includeContent = canExposeSharedContent(row.item.itemType as ContextItemType, permissions);

  return {
    item: serializeShare({
      share: row.share,
      workspaceName: row.workspace.name,
      workspaceStatus: row.workspace.status,
      contentText: includeContent ? row.item.contentText : null,
    }),
  };
}

export async function removeSharedProjectContext(
  db: Database,
  userId: string,
  projectId: string,
  shareId: string,
) {
  const access = await requireProjectWriteAccess(db, userId, projectId);
  const rows = await db
    .select()
    .from(projectContextShares)
    .where(and(eq(projectContextShares.id, shareId), eq(projectContextShares.projectId, projectId)))
    .limit(1);
  const share = rows[0];
  if (!share) {
    throw new DomainError('NOT_FOUND', 'Shared project context not found');
  }
  if (share.status === 'removed' && share.userRemovedAt) {
    return { ok: true as const, affected: 0 };
  }

  const now = new Date();
  await db
    .update(projectContextShares)
    .set({ status: 'removed', userRemovedAt: now, updatedAt: now })
    .where(eq(projectContextShares.id, shareId));

  await writeAuditEvent(db, {
    action: 'project_context.share_removed',
    resourceType: 'project_context_share',
    resourceId: shareId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId,
    workspaceId: share.sourceWorkspaceId,
    metadata: { sticky: true },
  });

  return { ok: true as const, affected: 1 };
}

/**
 * Explicit authorized re-share after sticky user removal.
 * Binds to project + source item; validates eligibility server-side.
 */
export async function reshareProjectContext(
  db: Database,
  userId: string,
  projectId: string,
  sourceContextItemId: string,
) {
  const access = await requireProjectWriteAccess(db, userId, projectId);

  const rows = await db
    .select({
      item: workspaceContextItems,
      workspace: workspaces,
    })
    .from(workspaceContextItems)
    .innerJoin(workspaces, eq(workspaces.id, workspaceContextItems.workspaceId))
    .where(eq(workspaceContextItems.id, sourceContextItemId))
    .limit(1);

  const row = rows[0];
  if (!row || row.item.projectId !== projectId) {
    // Do not leak whether the item exists in another project.
    throw new DomainError('NOT_FOUND', 'Source context item not found in this project');
  }
  if (row.item.status !== 'active' || row.workspace.status !== 'active') {
    throw new DomainError('FORBIDDEN', 'Source context item is not eligible for project sharing');
  }

  const permissions = normalizeWorkspacePermissions(row.workspace.permissions);
  if (!permissions.shareToProject) {
    throw new DomainError('FORBIDDEN', 'Workspace shareToProject permission is disabled');
  }

  const now = new Date();
  const existing = await db
    .select()
    .from(projectContextShares)
    .where(
      and(
        eq(projectContextShares.projectId, projectId),
        eq(projectContextShares.sourceContextItemId, sourceContextItemId),
      ),
    )
    .limit(1);

  let share: ShareRow;
  const current = existing[0];
  if (current) {
    const [updated] = await db
      .update(projectContextShares)
      .set({
        itemType: row.item.itemType,
        sourceItemKey: row.item.itemKey,
        relativePath: row.item.relativePath,
        contentHash: row.item.contentHash,
        status: 'active',
        userRemovedAt: null,
        updatedAt: now,
      })
      .where(eq(projectContextShares.id, current.id))
      .returning();
    if (!updated) {
      throw new DomainError('VALIDATION_ERROR', 'Failed to reshare context item');
    }
    share = updated;
  } else {
    const [created] = await db
      .insert(projectContextShares)
      .values({
        organizationId: row.item.organizationId,
        projectId,
        sourceWorkspaceId: row.item.workspaceId,
        sourceContextItemId: row.item.id,
        itemType: row.item.itemType,
        sourceItemKey: row.item.itemKey,
        relativePath: row.item.relativePath,
        contentHash: row.item.contentHash,
        status: 'active',
        userRemovedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!created) {
      throw new DomainError('VALIDATION_ERROR', 'Failed to reshare context item');
    }
    share = created;
  }

  await writeAuditEvent(db, {
    action: 'project_context.share_restored',
    resourceType: 'project_context_share',
    resourceId: share.id,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId,
    workspaceId: row.workspace.id,
    metadata: { sourceContextItemId },
  });

  return {
    item: serializeShare({
      share,
      workspaceName: row.workspace.name,
      workspaceStatus: row.workspace.status,
    }),
  };
}

export async function getSharedProjectContextStatus(
  db: Database,
  userId: string,
  projectId: string,
) {
  await requireProjectAccess(db, userId, projectId);

  const rows = await db
    .select({
      share: projectContextShares,
      item: workspaceContextItems,
      workspace: workspaces,
    })
    .from(projectContextShares)
    .innerJoin(
      workspaceContextItems,
      eq(workspaceContextItems.id, projectContextShares.sourceContextItemId),
    )
    .innerJoin(workspaces, eq(workspaces.id, projectContextShares.sourceWorkspaceId))
    .where(eq(projectContextShares.projectId, projectId))
    .orderBy(asc(workspaces.name), asc(projectContextShares.id));

  let discoverableCount = 0;
  let removedCount = 0;
  let staleCount = 0;
  const byWorkspaceMap = new Map<string, { workspaceName: string; discoverableCount: number }>();

  for (const row of rows) {
    if (row.share.status === 'removed') removedCount += 1;
    if (row.share.status === 'stale') staleCount += 1;

    if (isRowDiscoverable(row)) {
      discoverableCount += 1;
      const current = byWorkspaceMap.get(row.workspace.id) ?? {
        workspaceName: row.workspace.name,
        discoverableCount: 0,
      };
      current.discoverableCount += 1;
      byWorkspaceMap.set(row.workspace.id, current);
    }
  }

  return {
    projectId,
    discoverableCount,
    removedCount,
    staleCount,
    // Only discoverable workspaces — no leakage of removed/stale workspace names via empty buckets.
    byWorkspace: [...byWorkspaceMap.entries()]
      .map(([workspaceId, value]) => ({
        workspaceId,
        workspaceName: value.workspaceName,
        discoverableCount: value.discoverableCount,
      }))
      .sort(
        (a, b) =>
          a.workspaceName.localeCompare(b.workspaceName) ||
          a.workspaceId.localeCompare(b.workspaceId),
      ),
  };
}

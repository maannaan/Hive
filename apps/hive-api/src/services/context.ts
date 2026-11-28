import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  projectContextShares,
  projects,
  workspaceContextItems,
  workspaceCredentials,
  workspaces,
  workspaceSyncRuns,
} from '@hive/database';
import {
  assertItemAllowedByPermissions,
  assertWorkspaceCanSync,
  computeManifestHash,
  DomainError,
  isShareDiscoverable,
  itemKey,
  normalizeWorkspacePermissions,
  type ContextItemType,
  type WorkspacePermissions,
} from '@hive/domain';
import { generateEnrollmentCode, hashOpaqueSecret } from '../security/crypto.js';
import {
  requireProjectAccess,
  requireWorkspaceAccess,
  requireWorkspaceWriteAccess,
} from './authorization.js';
import { writeAuditEvent } from './audit.js';
import {
  markSharesForItems,
  markSharesForWorkspace,
  refreshShareForContextItem,
} from './project-context.js';
import { resolveWorkspaceFromCredential } from './workspaces.js';

const APPROVAL_TTL_MS = 1000 * 60 * 15;
const MAX_CONTENT_CHARS = 256 * 1024;

type PreviewItem = {
  itemType: ContextItemType;
  relativePath: string | null;
  contentHash: string;
  mimeOrKind?: string | undefined;
  byteSize?: number | undefined;
  contentText?: string | undefined;
};

function serializeItem(row: typeof workspaceContextItems.$inferSelect, includeContent = false) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    workspaceId: row.workspaceId,
    itemType: row.itemType,
    relativePath: row.relativePath,
    contentHash: row.contentHash,
    mimeOrKind: row.mimeOrKind,
    byteSize: row.byteSize,
    status: row.status,
    permissionScope: row.permissionScope,
    connectorVersion: row.connectorVersion,
    capturedAt: row.capturedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(includeContent ? { contentText: row.contentText } : {}),
  };
}

async function loadWorkspaceGraph(db: Database, workspaceId: string) {
  const rows = await db
    .select({
      workspace: workspaces,
      project: projects,
    })
    .from(workspaces)
    .innerJoin(projects, eq(projects.id, workspaces.projectId))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new DomainError('NOT_FOUND', 'Workspace not found');
  }
  return row;
}

function filterAcceptedItems(
  items: PreviewItem[],
  permissions: WorkspacePermissions,
): {
  accepted: PreviewItem[];
  rejected: Array<{ itemType: ContextItemType; relativePath: string | null; reason: string }>;
} {
  const accepted: PreviewItem[] = [];
  const rejected: Array<{
    itemType: ContextItemType;
    relativePath: string | null;
    reason: string;
  }> = [];
  for (const item of items) {
    try {
      assertItemAllowedByPermissions(item.itemType, permissions);
      if (item.contentText && item.contentText.length > MAX_CONTENT_CHARS) {
        rejected.push({
          itemType: item.itemType,
          relativePath: item.relativePath,
          reason: 'content_too_large',
        });
        continue;
      }
      accepted.push(item);
    } catch (error) {
      rejected.push({
        itemType: item.itemType,
        relativePath: item.relativePath,
        reason: error instanceof DomainError ? error.message : 'rejected',
      });
    }
  }
  return { accepted, rejected };
}

export async function previewContext(
  db: Database,
  credential: string,
  workspaceId: string,
  input: {
    localRootName: string;
    connectorVersion: string;
    items: PreviewItem[];
    scanComplete: true;
  },
) {
  const workspaceAuth = await resolveWorkspaceFromCredential(db, credential);
  if (workspaceAuth.id !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'Workspace credential does not match requested workspace');
  }
  const { workspace, project } = await loadWorkspaceGraph(db, workspaceId);
  const previewPermissions = normalizeWorkspacePermissions(workspace.permissions);
  assertWorkspaceCanSync(workspace.status, previewPermissions);

  const { accepted, rejected } = filterAcceptedItems(input.items, previewPermissions);
  const manifestHash = computeManifestHash({
    workspaceId,
    permissionScope: previewPermissions,
    items: accepted.map((item) => ({
      itemType: item.itemType,
      relativePath: item.relativePath,
      contentHash: item.contentHash,
    })),
  });

  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);
  const previewItems = accepted.map((item) => ({
    itemType: item.itemType,
    relativePath: item.relativePath,
    contentHash: item.contentHash,
    ...(item.mimeOrKind !== undefined ? { mimeOrKind: item.mimeOrKind } : {}),
    ...(item.byteSize !== undefined ? { byteSize: item.byteSize } : {}),
    ...(item.contentText !== undefined ? { contentText: item.contentText } : {}),
  }));
  const [run] = await db
    .insert(workspaceSyncRuns)
    .values({
      organizationId: project.organizationId,
      projectId: project.id,
      workspaceId,
      status: 'previewed',
      manifestHash,
      permissionScope: previewPermissions,
      scanComplete: new Date(),
      previewItems,
      itemCounts: { accepted: accepted.length, rejected: rejected.length },
      connectorVersion: input.connectorVersion,
      localRootName: input.localRootName,
      approvalExpiresAt: expiresAt,
    })
    .returning();

  if (!run) {
    throw new DomainError('VALIDATION_ERROR', 'Failed to create sync preview');
  }

  await writeAuditEvent(db, {
    action: 'context.previewed',
    resourceType: 'workspace_sync_run',
    resourceId: run.id,
    organizationId: project.organizationId,
    projectId: project.id,
    workspaceId,
    metadata: { accepted: accepted.length, rejected: rejected.length, manifestHash },
  });

  return {
    syncRunId: run.id,
    manifestHash,
    acceptedCount: accepted.length,
    rejected,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function approveContext(
  db: Database,
  credential: string,
  workspaceId: string,
  input: { syncRunId: string; manifestHash: string },
) {
  const workspaceAuth = await resolveWorkspaceFromCredential(db, credential);
  if (workspaceAuth.id !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'Workspace credential does not match requested workspace');
  }
  const { workspace, project } = await loadWorkspaceGraph(db, workspaceId);
  const approvePermissions = normalizeWorkspacePermissions(workspace.permissions);
  assertWorkspaceCanSync(workspace.status, approvePermissions);

  const runs = await db
    .select()
    .from(workspaceSyncRuns)
    .where(
      and(
        eq(workspaceSyncRuns.id, input.syncRunId),
        eq(workspaceSyncRuns.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  const run = runs[0];
  if (!run) {
    throw new DomainError('NOT_FOUND', 'Sync preview not found');
  }
  if (run.status !== 'previewed' && run.status !== 'approved') {
    throw new DomainError('CONFLICT', 'Sync run is not awaiting approval');
  }
  if (run.approvalExpiresAt && run.approvalExpiresAt.getTime() < Date.now()) {
    throw new DomainError('UNAUTHORIZED', 'Sync preview approval window expired');
  }
  if (run.manifestHash !== input.manifestHash) {
    throw new DomainError('CONFLICT', 'Manifest hash does not match preview');
  }

  // Recompute against current permissions + stored preview items.
  const recomputed = computeManifestHash({
    workspaceId,
    permissionScope: approvePermissions,
    items: run.previewItems.map((item) => ({
      itemType: item.itemType as ContextItemType,
      relativePath: item.relativePath,
      contentHash: item.contentHash,
    })),
  });
  if (recomputed !== run.manifestHash || recomputed !== input.manifestHash) {
    throw new DomainError(
      'CONFLICT',
      'Preview binding changed (permissions or manifest); request a new preview',
    );
  }

  const approvalToken = generateEnrollmentCode().replace(/^enr_/, 'apr_');
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);
  await db
    .update(workspaceSyncRuns)
    .set({
      status: 'approved',
      approvalTokenHash: hashOpaqueSecret(approvalToken),
      approvalExpiresAt: expiresAt,
      approvalUsedAt: null,
      permissionScope: approvePermissions,
    })
    .where(eq(workspaceSyncRuns.id, run.id));

  await writeAuditEvent(db, {
    action: 'context.approved',
    resourceType: 'workspace_sync_run',
    resourceId: run.id,
    organizationId: project.organizationId,
    projectId: project.id,
    workspaceId,
    metadata: { manifestHash: run.manifestHash },
  });

  return {
    approvalId: run.id,
    approvalToken,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function syncContext(
  db: Database,
  credential: string,
  workspaceId: string,
  input: {
    syncRunId: string;
    approvalId: string;
    approvalToken: string;
    manifestHash: string;
    scanComplete: true;
    items: PreviewItem[];
    deletionManifest: Array<{ itemType: ContextItemType; relativePath: string | null }>;
    localRootName: string;
    connectorVersion: string;
  },
) {
  const workspaceAuth = await resolveWorkspaceFromCredential(db, credential);
  if (workspaceAuth.id !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'Workspace credential does not match requested workspace');
  }
  const { workspace, project } = await loadWorkspaceGraph(db, workspaceId);
  const permissions = normalizeWorkspacePermissions(workspace.permissions);
  assertWorkspaceCanSync(workspace.status, permissions);

  if (input.syncRunId !== input.approvalId) {
    throw new DomainError('VALIDATION_ERROR', 'approvalId must equal syncRunId');
  }

  const runs = await db
    .select()
    .from(workspaceSyncRuns)
    .where(
      and(
        eq(workspaceSyncRuns.id, input.syncRunId),
        eq(workspaceSyncRuns.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  const run = runs[0];
  if (!run) {
    throw new DomainError('NOT_FOUND', 'Sync run not found');
  }
  if (run.status !== 'approved') {
    throw new DomainError('CONFLICT', 'Sync run is not approved');
  }
  if (!run.approvalTokenHash || !run.approvalExpiresAt) {
    throw new DomainError('UNAUTHORIZED', 'Missing approval token binding');
  }
  if (run.approvalUsedAt) {
    throw new DomainError('CONFLICT', 'Approval token already used');
  }
  if (run.approvalExpiresAt.getTime() < Date.now()) {
    throw new DomainError('UNAUTHORIZED', 'Approval expired');
  }
  if (hashOpaqueSecret(input.approvalToken) !== run.approvalTokenHash) {
    throw new DomainError('UNAUTHORIZED', 'Invalid approval token');
  }

  // Consume approval immediately after successful auth so failed post-auth
  // validation cannot replay the same single-use token (M2.1 hardening).
  const consumedAt = new Date();
  await db
    .update(workspaceSyncRuns)
    .set({ approvalUsedAt: consumedAt })
    .where(eq(workspaceSyncRuns.id, run.id));

  const failConsumedRun = async (error: DomainError): Promise<never> => {
    await db
      .update(workspaceSyncRuns)
      .set({
        status: 'failed',
        finishedAt: new Date(),
        errorSummary: error.message,
      })
      .where(eq(workspaceSyncRuns.id, run.id));
    throw error;
  };

  if (!input.scanComplete || !run.scanComplete) {
    await failConsumedRun(new DomainError('VALIDATION_ERROR', 'Deletions require a complete scan'));
  }

  const { accepted } = filterAcceptedItems(input.items, permissions);
  const incomingHash = computeManifestHash({
    workspaceId,
    permissionScope: permissions,
    items: accepted.map((item) => ({
      itemType: item.itemType,
      relativePath: item.relativePath,
      contentHash: item.contentHash,
    })),
  });

  if (
    incomingHash !== input.manifestHash ||
    incomingHash !== run.manifestHash ||
    run.manifestHash !== input.manifestHash
  ) {
    await failConsumedRun(
      new DomainError(
        'CONFLICT',
        'Sync manifest does not match approved preview; request a new preview and approval',
      ),
    );
  }

  // Deletion manifest must only reference previewed keys or previously known active items.
  const previewKeys = new Set(
    run.previewItems.map((item) => itemKey(item.itemType as ContextItemType, item.relativePath)),
  );
  const existingActive = await db
    .select()
    .from(workspaceContextItems)
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    );
  const knownActiveKeys = new Set(existingActive.map((row) => row.itemKey));
  for (const del of input.deletionManifest) {
    const key = itemKey(del.itemType, del.relativePath);
    if (!previewKeys.has(key) && !knownActiveKeys.has(key)) {
      await failConsumedRun(
        new DomainError(
          'VALIDATION_ERROR',
          `Deletion manifest references unknown key ${key}; not in preview or known active set`,
        ),
      );
    }
  }

  let upserted = 0;
  let deleted = 0;
  const now = new Date();
  const touchedItemIds: string[] = [];
  const deletedItemIds: string[] = [];

  for (const item of accepted) {
    const key = itemKey(item.itemType, item.relativePath);
    const existing = await db
      .select()
      .from(workspaceContextItems)
      .where(
        and(
          eq(workspaceContextItems.workspaceId, workspaceId),
          eq(workspaceContextItems.itemKey, key),
        ),
      )
      .limit(1);
    const row = existing[0];
    if (row) {
      await db
        .update(workspaceContextItems)
        .set({
          contentHash: item.contentHash,
          mimeOrKind: item.mimeOrKind ?? null,
          byteSize: item.byteSize ?? null,
          contentText: item.contentText ?? null,
          permissionScope: permissions,
          status: 'active',
          connectorVersion: input.connectorVersion,
          updatedAt: now,
        })
        .where(eq(workspaceContextItems.id, row.id));
      touchedItemIds.push(row.id);
    } else {
      const [created] = await db
        .insert(workspaceContextItems)
        .values({
          organizationId: project.organizationId,
          projectId: project.id,
          workspaceId,
          itemType: item.itemType,
          relativePath: item.relativePath,
          contentHash: item.contentHash,
          mimeOrKind: item.mimeOrKind ?? null,
          byteSize: item.byteSize ?? null,
          contentText: item.contentText ?? null,
          permissionScope: permissions,
          status: 'active',
          connectorVersion: input.connectorVersion,
          itemKey: key,
          capturedAt: now,
          updatedAt: now,
        })
        .returning();
      if (created) touchedItemIds.push(created.id);
    }
    upserted += 1;
  }

  for (const del of input.deletionManifest) {
    const key = itemKey(del.itemType, del.relativePath);
    const existing = await db
      .select()
      .from(workspaceContextItems)
      .where(
        and(
          eq(workspaceContextItems.workspaceId, workspaceId),
          eq(workspaceContextItems.itemKey, key),
        ),
      )
      .limit(1);
    const row = existing[0];
    if (!row) {
      // idempotent no-op
      continue;
    }
    if (row.status === 'deleted' || row.status === 'revoked') {
      continue;
    }
    await db
      .update(workspaceContextItems)
      .set({ status: 'deleted', updatedAt: now })
      .where(eq(workspaceContextItems.id, row.id));
    deletedItemIds.push(row.id);
    deleted += 1;
  }

  await db
    .update(workspaceSyncRuns)
    .set({
      status: 'succeeded',
      approvalUsedAt: now,
      finishedAt: now,
      itemCounts: { upserted, deleted },
      localRootName: input.localRootName,
      connectorVersion: input.connectorVersion,
    })
    .where(eq(workspaceSyncRuns.id, run.id));

  await db
    .update(workspaces)
    .set({
      localRootName: input.localRootName,
      connectorVersion: input.connectorVersion,
      lastSyncAt: now,
      lastSeenAt: now,
      updatedAt: now,
    })
    .where(eq(workspaces.id, workspaceId));

  if (deletedItemIds.length > 0) {
    await markSharesForItems(db, deletedItemIds, 'removed');
  }
  if (permissions.shareToProject && touchedItemIds.length > 0) {
    const refreshed = await db
      .select()
      .from(workspaceContextItems)
      .where(inArray(workspaceContextItems.id, touchedItemIds));
    for (const item of refreshed) {
      await refreshShareForContextItem(db, item);
    }
  }

  await writeAuditEvent(db, {
    action: 'context.captured',
    resourceType: 'workspace_sync_run',
    resourceId: run.id,
    organizationId: project.organizationId,
    projectId: project.id,
    workspaceId,
    metadata: { upserted, deleted, manifestHash: input.manifestHash },
  });
  if (deleted > 0) {
    await writeAuditEvent(db, {
      action: 'context.updated',
      resourceType: 'workspace',
      resourceId: workspaceId,
      organizationId: project.organizationId,
      projectId: project.id,
      workspaceId,
      metadata: { deleted },
    });
  }

  return {
    syncRunId: run.id,
    upserted,
    deleted,
    status: 'succeeded' as const,
  };
}

/**
 * Project-scoped context inventory — same eligibility as shared-context list/search.
 * Joins `project_context_shares` and applies canonical `isShareDiscoverable`
 * (including sticky `userRemovedAt`). Does not expose private workspace-local items.
 */
export async function listProjectContext(db: Database, userId: string, projectId: string) {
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
    .orderBy(asc(projectContextShares.createdAt), asc(projectContextShares.id));

  // Eligibility before any response assembly (this route has no pagination; filter is the total).
  return rows
    .filter((row) =>
      isShareDiscoverable({
        shareStatus: row.share.status,
        sourceItemStatus: row.item.status,
        workspaceStatus: row.workspace.status,
        workspacePermissions: normalizeWorkspacePermissions(row.workspace.permissions),
        userRemovedAt: row.share.userRemovedAt,
      }),
    )
    .map((row) => serializeItem(row.item));
}

export async function listWorkspaceContext(db: Database, userId: string, workspaceId: string) {
  await requireWorkspaceAccess(db, userId, workspaceId);
  const rows = await db
    .select()
    .from(workspaceContextItems)
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    );
  return rows.map((row) => serializeItem(row));
}

export async function getContextItem(db: Database, userId: string, itemId: string) {
  const rows = await db
    .select()
    .from(workspaceContextItems)
    .where(eq(workspaceContextItems.id, itemId))
    .limit(1);
  const row = rows[0];
  if (!row || row.status !== 'active') {
    throw new DomainError('NOT_FOUND', 'Context item not found');
  }
  await requireWorkspaceAccess(db, userId, row.workspaceId);
  return serializeItem(row, true);
}

export async function getSyncStatus(db: Database, userId: string, workspaceId: string) {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);
  const active = await db
    .select()
    .from(workspaceContextItems)
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    );
  const runs = await db
    .select()
    .from(workspaceSyncRuns)
    .where(eq(workspaceSyncRuns.workspaceId, workspaceId))
    .orderBy(desc(workspaceSyncRuns.startedAt))
    .limit(1);
  const last = runs[0];
  return {
    workspaceId,
    workspaceStatus: access.workspace.status,
    localRootName: access.workspace.localRootName,
    connectorVersion: access.workspace.connectorVersion,
    lastSyncAt: access.workspace.lastSyncAt ? access.workspace.lastSyncAt.toISOString() : null,
    activeItemCount: active.length,
    lastSyncRunStatus: last ? last.status : null,
  };
}

export async function deleteContextItem(db: Database, userId: string, itemId: string) {
  const rows = await db
    .select()
    .from(workspaceContextItems)
    .where(eq(workspaceContextItems.id, itemId))
    .limit(1);
  const row = rows[0];
  if (!row) {
    throw new DomainError('NOT_FOUND', 'Context item not found');
  }
  const access = await requireWorkspaceWriteAccess(db, userId, row.workspaceId);
  if (row.status === 'deleted' || row.status === 'revoked') {
    return { ok: true as const, affected: 0 };
  }
  await db
    .update(workspaceContextItems)
    .set({ status: 'deleted', updatedAt: new Date() })
    .where(eq(workspaceContextItems.id, itemId));
  await markSharesForItems(db, [itemId], 'removed');
  await writeAuditEvent(db, {
    action: 'context.deleted',
    resourceType: 'workspace_context_item',
    resourceId: itemId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId: access.project.id,
    workspaceId: row.workspaceId,
  });
  return { ok: true as const, affected: 1 };
}

export async function clearWorkspaceContext(db: Database, userId: string, workspaceId: string) {
  const access = await requireWorkspaceWriteAccess(db, userId, workspaceId);
  const active = await db
    .select()
    .from(workspaceContextItems)
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    );
  if (active.length === 0) {
    return { ok: true as const, affected: 0 };
  }
  await db
    .update(workspaceContextItems)
    .set({ status: 'deleted', updatedAt: new Date() })
    .where(
      inArray(
        workspaceContextItems.id,
        active.map((row) => row.id),
      ),
    );
  await markSharesForItems(
    db,
    active.map((row) => row.id),
    'removed',
  );
  await writeAuditEvent(db, {
    action: 'context.deleted',
    resourceType: 'workspace',
    resourceId: workspaceId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId: access.project.id,
    workspaceId,
    metadata: { cleared: active.length },
  });
  return { ok: true as const, affected: active.length };
}

export async function disconnectConnector(db: Database, credential: string, workspaceId: string) {
  const workspace = await resolveWorkspaceFromCredential(db, credential);
  if (workspace.id !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'Workspace credential does not match requested workspace');
  }
  const { project } = await loadWorkspaceGraph(db, workspaceId);
  const now = new Date();

  await db
    .update(workspaceCredentials)
    .set({ revokedAt: now })
    .where(
      and(
        eq(workspaceCredentials.workspaceId, workspaceId),
        eq(workspaceCredentials.credentialHash, hashOpaqueSecret(credential)),
      ),
    );

  await db
    .update(workspaceContextItems)
    .set({ status: 'revoked', updatedAt: now })
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    );

  await markSharesForWorkspace(db, workspaceId, 'stale');

  await writeAuditEvent(db, {
    action: 'context.disconnected',
    resourceType: 'workspace',
    resourceId: workspaceId,
    organizationId: project.organizationId,
    projectId: project.id,
    workspaceId,
  });

  return { ok: true as const, workspaceStatus: workspace.status };
}

/** Used by revokeWorkspace to mark context non-active. */
export async function markWorkspaceContextRevoked(db: Database, workspaceId: string) {
  await db
    .update(workspaceContextItems)
    .set({ status: 'revoked', updatedAt: new Date() })
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        eq(workspaceContextItems.status, 'active'),
      ),
    );
  await markSharesForWorkspace(db, workspaceId, 'stale');
}

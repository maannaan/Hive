import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  DEFAULT_WORKSPACE_PERMISSIONS,
  workspaceCredentials,
  workspaceEnrollmentCodes,
  workspaces,
} from '@hive/database';
import {
  assertNonEmptyName,
  assertWorkspaceActiveForHeartbeat,
  assertWorkspaceCanEnroll,
  DomainError,
  mergeWorkspacePermissions,
  normalizeWorkspacePermissions,
  restrictiveWorkspacePermissions,
} from '@hive/domain';
import {
  generateEnrollmentCode,
  generateWorkspaceCredential,
  hashMatches,
  hashOpaqueSecret,
} from '../security/crypto.js';
import {
  requireProjectAccess,
  requireProjectWriteAccess,
  requireWorkspaceAccess,
  requireWorkspaceWriteAccess,
} from './authorization.js';
import { writeAuditEvent } from './audit.js';
import { markSharesForWorkspace, syncProjectSharesForWorkspace } from './project-context.js';
import { serializeWorkspace } from './serialize.js';

const ENROLLMENT_TTL_MS = 1000 * 60 * 60 * 24;

export async function registerWorkspace(
  db: Database,
  userId: string,
  projectId: string,
  name: string,
) {
  assertNonEmptyName(name, 'workspace name');
  const access = await requireProjectWriteAccess(db, userId, projectId);

  const permissions = restrictiveWorkspacePermissions();
  const [workspace] = await db
    .insert(workspaces)
    .values({
      projectId,
      name,
      status: 'pending_enrollment',
      permissions,
    })
    .returning();

  if (!workspace) {
    throw new DomainError('VALIDATION_ERROR', 'Failed to register workspace');
  }

  const enrollmentCode = generateEnrollmentCode();
  const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS);
  await db.insert(workspaceEnrollmentCodes).values({
    workspaceId: workspace.id,
    codeHash: hashOpaqueSecret(enrollmentCode),
    expiresAt,
    createdByUserId: userId,
  });

  await writeAuditEvent(db, {
    action: 'workspace.registered',
    resourceType: 'workspace',
    resourceId: workspace.id,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId,
    workspaceId: workspace.id,
    metadata: { name: workspace.name },
  });

  return {
    workspace: serializeWorkspace(workspace),
    enrollmentCode,
    enrollmentExpiresAt: expiresAt.toISOString(),
  };
}

export async function listWorkspacesForProject(db: Database, userId: string, projectId: string) {
  await requireProjectAccess(db, userId, projectId);
  const rows = await db.select().from(workspaces).where(eq(workspaces.projectId, projectId));
  return rows.map(serializeWorkspace);
}

export async function getWorkspaceForUser(db: Database, userId: string, workspaceId: string) {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);
  return serializeWorkspace(access.workspace);
}

export async function createEnrollmentCode(db: Database, userId: string, workspaceId: string) {
  const access = await requireWorkspaceWriteAccess(db, userId, workspaceId);
  assertWorkspaceCanEnroll(access.workspace.status);

  if (access.workspace.status === 'active') {
    throw new DomainError(
      'CONFLICT',
      'Workspace is already enrolled; revoke credentials before issuing a new enrollment code',
    );
  }

  const enrollmentCode = generateEnrollmentCode();
  const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MS);
  await db.insert(workspaceEnrollmentCodes).values({
    workspaceId,
    codeHash: hashOpaqueSecret(enrollmentCode),
    expiresAt,
    createdByUserId: userId,
  });

  await writeAuditEvent(db, {
    action: 'workspace.enrollment_code_created',
    resourceType: 'workspace',
    resourceId: workspaceId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId: access.project.id,
    workspaceId,
  });

  return {
    workspace: serializeWorkspace(access.workspace),
    enrollmentCode,
    enrollmentExpiresAt: expiresAt.toISOString(),
  };
}

export async function enrollWorkspace(db: Database, enrollmentCode: string) {
  const codeHash = hashOpaqueSecret(enrollmentCode);
  const codeRows = await db
    .select()
    .from(workspaceEnrollmentCodes)
    .where(eq(workspaceEnrollmentCodes.codeHash, codeHash))
    .limit(1);
  const code = codeRows[0];
  if (!code) {
    throw new DomainError('UNAUTHORIZED', 'Invalid enrollment code');
  }
  if (code.usedAt) {
    throw new DomainError('CONFLICT', 'Enrollment code has already been used');
  }
  if (code.expiresAt.getTime() < Date.now()) {
    throw new DomainError('UNAUTHORIZED', 'Enrollment code has expired');
  }

  const workspaceRows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, code.workspaceId))
    .limit(1);
  const workspace = workspaceRows[0];
  if (!workspace) {
    throw new DomainError('NOT_FOUND', 'Workspace not found');
  }
  assertWorkspaceCanEnroll(workspace.status);

  const credential = generateWorkspaceCredential();
  const now = new Date();

  await db
    .update(workspaceEnrollmentCodes)
    .set({ usedAt: now })
    .where(eq(workspaceEnrollmentCodes.id, code.id));

  await db.insert(workspaceCredentials).values({
    workspaceId: workspace.id,
    credentialHash: hashOpaqueSecret(credential),
    label: 'enrollment',
  });

  const [updated] = await db
    .update(workspaces)
    .set({
      status: 'active',
      updatedAt: now,
      lastSeenAt: now,
    })
    .where(eq(workspaces.id, workspace.id))
    .returning();

  if (!updated) {
    throw new DomainError('VALIDATION_ERROR', 'Failed to activate workspace');
  }

  await writeAuditEvent(db, {
    action: 'workspace.enrolled',
    resourceType: 'workspace',
    resourceId: workspace.id,
    projectId: workspace.projectId,
    workspaceId: workspace.id,
  });

  return {
    workspace: serializeWorkspace(updated),
    credential,
  };
}

export async function updateWorkspacePermissions(
  db: Database,
  userId: string,
  workspaceId: string,
  patch: {
    shareContext?: boolean | undefined;
    shareFiles?: boolean | undefined;
    shareCommands?: boolean | undefined;
    allowInboundSync?: boolean | undefined;
    shareToProject?: boolean | undefined;
  },
) {
  const access = await requireWorkspaceWriteAccess(db, userId, workspaceId);
  if (access.workspace.status === 'revoked') {
    throw new DomainError('FORBIDDEN', 'Cannot update permissions on a revoked workspace');
  }

  const previous = normalizeWorkspacePermissions(access.workspace.permissions);
  const permissions = mergeWorkspacePermissions(previous, patch);
  const [updated] = await db
    .update(workspaces)
    .set({ permissions, updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId))
    .returning();

  if (!updated) {
    throw new DomainError('NOT_FOUND', 'Workspace not found');
  }

  const enablingShare = permissions.shareToProject === true && previous.shareToProject === false;
  await syncProjectSharesForWorkspace(db, workspaceId, permissions, {
    // May restore lifecycle-removed shares; never clears sticky userRemovedAt.
    resurrectLifecycleRemoved: enablingShare,
  });

  await writeAuditEvent(db, {
    action: 'workspace.permissions_updated',
    resourceType: 'workspace',
    resourceId: workspaceId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId: access.project.id,
    workspaceId,
    metadata: { permissions },
  });

  return serializeWorkspace(updated);
}

export async function disableWorkspace(db: Database, userId: string, workspaceId: string) {
  const access = await requireWorkspaceWriteAccess(db, userId, workspaceId);
  if (access.workspace.status === 'revoked') {
    throw new DomainError('FORBIDDEN', 'Revoked workspaces cannot be disabled');
  }

  const [updated] = await db
    .update(workspaces)
    .set({ status: 'disabled', updatedAt: new Date() })
    .where(eq(workspaces.id, workspaceId))
    .returning();

  if (!updated) {
    throw new DomainError('NOT_FOUND', 'Workspace not found');
  }

  await markSharesForWorkspace(db, workspaceId, 'stale');

  await writeAuditEvent(db, {
    action: 'workspace.disabled',
    resourceType: 'workspace',
    resourceId: workspaceId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId: access.project.id,
    workspaceId,
  });

  return serializeWorkspace(updated);
}

export async function revokeWorkspace(db: Database, userId: string, workspaceId: string) {
  const access = await requireWorkspaceWriteAccess(db, userId, workspaceId);
  const now = new Date();

  const [updated] = await db
    .update(workspaces)
    .set({ status: 'revoked', updatedAt: now })
    .where(eq(workspaces.id, workspaceId))
    .returning();

  if (!updated) {
    throw new DomainError('NOT_FOUND', 'Workspace not found');
  }

  await db
    .update(workspaceCredentials)
    .set({ revokedAt: now })
    .where(
      and(
        eq(workspaceCredentials.workspaceId, workspaceId),
        isNull(workspaceCredentials.revokedAt),
      ),
    );

  const { markWorkspaceContextRevoked } = await import('./context.js');
  await markWorkspaceContextRevoked(db, workspaceId);

  await writeAuditEvent(db, {
    action: 'workspace.revoked',
    resourceType: 'workspace',
    resourceId: workspaceId,
    actorUserId: userId,
    organizationId: access.organization.id,
    projectId: access.project.id,
    workspaceId,
  });

  return serializeWorkspace(updated);
}

export async function resolveWorkspaceFromCredential(db: Database, credential: string) {
  const credentialHash = hashOpaqueSecret(credential);
  const rows = await db
    .select({
      credential: workspaceCredentials,
      workspace: workspaces,
    })
    .from(workspaceCredentials)
    .innerJoin(workspaces, eq(workspaces.id, workspaceCredentials.workspaceId))
    .where(
      and(
        eq(workspaceCredentials.credentialHash, credentialHash),
        isNull(workspaceCredentials.revokedAt),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new DomainError('UNAUTHORIZED', 'Invalid or revoked workspace credential');
  }
  if (!hashMatches(credential, row.credential.credentialHash)) {
    throw new DomainError('UNAUTHORIZED', 'Invalid or revoked workspace credential');
  }
  return row.workspace;
}

export async function heartbeatWorkspace(db: Database, credential: string, workspaceId: string) {
  const workspace = await resolveWorkspaceFromCredential(db, credential);
  if (workspace.id !== workspaceId) {
    throw new DomainError('FORBIDDEN', 'Workspace credential does not match requested workspace');
  }
  assertWorkspaceActiveForHeartbeat(workspace.status);

  const now = new Date();
  const [updated] = await db
    .update(workspaces)
    .set({ lastSeenAt: now, updatedAt: now })
    .where(eq(workspaces.id, workspaceId))
    .returning();

  if (!updated) {
    throw new DomainError('NOT_FOUND', 'Workspace not found');
  }

  return {
    workspaceId: updated.id,
    status: updated.status,
    lastSeenAt: now.toISOString(),
  };
}

export { DEFAULT_WORKSPACE_PERMISSIONS };

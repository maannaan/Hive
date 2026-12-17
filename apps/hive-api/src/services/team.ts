import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  auditEvents,
  organizationMemberships,
  projectInvitations,
  projectMemberships,
  projects,
  users,
  workItems,
} from '@hive/database';
import { DomainError } from '@hive/domain';
import { writeAuditEvent } from './audit.js';
import {
  requireProjectAccess,
  requireProjectWriteAccess,
  userCanAccessProject,
} from './authorization.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function findUserByEmail(db: Database, email: string) {
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizeEmail(email)}`)
    .limit(1);
  return rows[0];
}

function serializeInvitation(row: typeof projectInvitations.$inferSelect) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    email: row.email,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeWorkItem(row: typeof workItems.$inferSelect) {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    details: row.details,
    ownerUserId: row.ownerUserId,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeActivity(row: {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  actorUserId: string | null;
  projectId: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    actorUserId: row.actorUserId,
    projectId: row.projectId,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function inviteToProject(
  db: Database,
  userId: string,
  projectId: string,
  email: string,
) {
  const access = await requireProjectWriteAccess(db, userId, projectId);
  const normalized = normalizeEmail(email);
  const invitee = await findUserByEmail(db, normalized);
  if (!invitee) {
    throw new DomainError('NOT_FOUND', 'No account uses that email');
  }
  if (await userCanAccessProject(db, invitee.id, projectId)) {
    throw new DomainError('CONFLICT', 'That person already has access to this project');
  }
  const pending = await db
    .select()
    .from(projectInvitations)
    .where(
      and(
        eq(projectInvitations.projectId, projectId),
        eq(projectInvitations.email, normalized),
        eq(projectInvitations.status, 'pending'),
      ),
    )
    .limit(1);
  const existing = pending[0];
  if (existing && existing.expiresAt.getTime() > Date.now()) {
    throw new DomainError('CONFLICT', 'An invitation is already pending for that email');
  }
  if (existing) {
    await db
      .update(projectInvitations)
      .set({ status: 'revoked' })
      .where(eq(projectInvitations.id, existing.id));
  }
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  const [row] = await db
    .insert(projectInvitations)
    .values({
      organizationId: access.project.organizationId,
      projectId,
      email: normalized,
      invitedByUserId: userId,
      expiresAt,
    })
    .returning();
  if (!row) throw new DomainError('INVARIANT_VIOLATION', 'Invitation was not stored');
  await writeAuditEvent(db, {
    action: 'project.invitation.created',
    resourceType: 'project_invitation',
    resourceId: row.id,
    actorUserId: userId,
    organizationId: access.project.organizationId,
    projectId,
    metadata: { invitationId: row.id },
  });
  return serializeInvitation(row);
}

export async function listMyInvitations(db: Database, userId: string) {
  const me = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const email = me[0]?.email;
  if (!email) return [];
  const rows = await db
    .select()
    .from(projectInvitations)
    .where(
      and(
        eq(projectInvitations.email, normalizeEmail(email)),
        eq(projectInvitations.status, 'pending'),
      ),
    )
    .orderBy(desc(projectInvitations.createdAt));
  return rows.filter((row) => row.expiresAt.getTime() > Date.now()).map(serializeInvitation);
}

export async function acceptInvitation(db: Database, userId: string, invitationId: string) {
  const me = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = me[0];
  if (!user) throw new DomainError('UNAUTHORIZED', 'Not authenticated');
  const rows = await db
    .select()
    .from(projectInvitations)
    .where(eq(projectInvitations.id, invitationId))
    .limit(1);
  const invitation = rows[0];
  if (!invitation || invitation.email !== normalizeEmail(user.email)) {
    throw new DomainError('NOT_FOUND', 'Invitation not found');
  }
  if (invitation.status !== 'pending') {
    throw new DomainError('CONFLICT', 'Invitation is no longer pending');
  }
  if (invitation.expiresAt.getTime() <= Date.now()) {
    throw new DomainError('CONFLICT', 'Invitation has expired');
  }
  const membership = await db
    .select({ id: organizationMemberships.id })
    .from(organizationMemberships)
    .where(
      and(
        eq(organizationMemberships.organizationId, invitation.organizationId),
        eq(organizationMemberships.userId, userId),
      ),
    )
    .limit(1);
  if (!membership[0]) {
    await db.insert(organizationMemberships).values({
      organizationId: invitation.organizationId,
      userId,
      role: 'member',
    });
  }
  await db
    .insert(projectMemberships)
    .values({ projectId: invitation.projectId, userId, role: 'member' })
    .onConflictDoNothing();
  const [updated] = await db
    .update(projectInvitations)
    .set({ status: 'accepted', acceptedByUserId: userId, acceptedAt: new Date() })
    .where(eq(projectInvitations.id, invitation.id))
    .returning();
  if (!updated) throw new DomainError('INVARIANT_VIOLATION', 'Invitation was not accepted');
  await writeAuditEvent(db, {
    action: 'project.invitation.accepted',
    resourceType: 'project_invitation',
    resourceId: invitation.id,
    actorUserId: userId,
    organizationId: invitation.organizationId,
    projectId: invitation.projectId,
    metadata: { invitationId: invitation.id },
  });
  return serializeInvitation(updated);
}

export async function listProjectActivity(db: Database, userId: string, projectId: string) {
  await requireProjectAccess(db, userId, projectId);
  const rows = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      resourceType: auditEvents.resourceType,
      resourceId: auditEvents.resourceId,
      actorUserId: auditEvents.actorUserId,
      projectId: auditEvents.projectId,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .where(eq(auditEvents.projectId, projectId))
    .orderBy(desc(auditEvents.createdAt))
    .limit(50);
  return rows.map(serializeActivity);
}

export async function listMyActivity(db: Database, userId: string) {
  const memberships = await db
    .select()
    .from(organizationMemberships)
    .where(eq(organizationMemberships.userId, userId));
  const projectIds = new Set<string>();
  for (const membership of memberships) {
    if (membership.role === 'owner' || membership.role === 'admin') {
      const rows = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.organizationId, membership.organizationId));
      for (const row of rows) projectIds.add(row.id);
    }
  }
  const direct = await db
    .select({ projectId: projectMemberships.projectId })
    .from(projectMemberships)
    .where(eq(projectMemberships.userId, userId));
  for (const row of direct) projectIds.add(row.projectId);
  const ids = [...projectIds];
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: auditEvents.id,
      action: auditEvents.action,
      resourceType: auditEvents.resourceType,
      resourceId: auditEvents.resourceId,
      actorUserId: auditEvents.actorUserId,
      projectId: auditEvents.projectId,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .where(inArray(auditEvents.projectId, ids))
    .orderBy(desc(auditEvents.createdAt))
    .limit(50);
  return rows.map(serializeActivity);
}

export async function createWorkItem(
  db: Database,
  userId: string,
  projectId: string,
  input: { title: string; details?: string },
) {
  const access = await requireProjectAccess(db, userId, projectId);
  const [row] = await db
    .insert(workItems)
    .values({
      organizationId: access.project.organizationId,
      projectId,
      title: input.title.trim(),
      details: input.details?.trim() ?? '',
      ownerUserId: userId,
      createdByUserId: userId,
    })
    .returning();
  if (!row) throw new DomainError('INVARIANT_VIOLATION', 'Work item was not stored');
  await writeAuditEvent(db, {
    action: 'work_item.created',
    resourceType: 'work_item',
    resourceId: row.id,
    actorUserId: userId,
    organizationId: access.project.organizationId,
    projectId,
    metadata: { workItemId: row.id },
  });
  return serializeWorkItem(row);
}

export async function listWorkItems(db: Database, userId: string, projectId: string) {
  await requireProjectAccess(db, userId, projectId);
  const rows = await db
    .select()
    .from(workItems)
    .where(eq(workItems.projectId, projectId))
    .orderBy(desc(workItems.createdAt));
  return rows.map(serializeWorkItem);
}

export async function handoffWorkItem(
  db: Database,
  userId: string,
  projectId: string,
  workItemId: string,
  email: string,
) {
  const access = await requireProjectAccess(db, userId, projectId);
  const rows = await db
    .select()
    .from(workItems)
    .where(and(eq(workItems.id, workItemId), eq(workItems.projectId, projectId)))
    .limit(1);
  const item = rows[0];
  if (!item) throw new DomainError('NOT_FOUND', 'Work item not found');
  const canAssign =
    item.ownerUserId === userId ||
    access.membership.role === 'owner' ||
    access.membership.role === 'admin';
  if (!canAssign) {
    throw new DomainError('FORBIDDEN', 'Only the owner or a project admin can hand off this item');
  }
  const target = await findUserByEmail(db, email);
  if (!target) throw new DomainError('NOT_FOUND', 'No account uses that email');
  if (!(await userCanAccessProject(db, target.id, projectId))) {
    throw new DomainError('FORBIDDEN', 'That person is not on this project');
  }
  if (target.id === item.ownerUserId) {
    throw new DomainError('CONFLICT', 'That person already owns this work item');
  }
  const [updated] = await db
    .update(workItems)
    .set({ ownerUserId: target.id, updatedAt: new Date() })
    .where(eq(workItems.id, item.id))
    .returning();
  if (!updated) throw new DomainError('INVARIANT_VIOLATION', 'Work item was not updated');
  await writeAuditEvent(db, {
    action: 'work_item.handed_off',
    resourceType: 'work_item',
    resourceId: item.id,
    actorUserId: userId,
    organizationId: access.project.organizationId,
    projectId,
    metadata: { fromUserId: item.ownerUserId, toUserId: target.id },
  });
  return serializeWorkItem(updated);
}

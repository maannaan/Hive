import { and, eq } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  organizationMemberships,
  organizations,
  projectMemberships,
  projects,
  workspaces,
} from '@hive/database';
import { DomainError, type MembershipRole } from '@hive/domain';

const WRITE_ROLES: MembershipRole[] = ['owner', 'admin'];

async function hasProjectMembership(
  db: Database,
  userId: string,
  projectId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: projectMemberships.id })
    .from(projectMemberships)
    .where(and(eq(projectMemberships.projectId, projectId), eq(projectMemberships.userId, userId)))
    .limit(1);
  return Boolean(rows[0]);
}

async function assertMemberProjectGrant(
  db: Database,
  userId: string,
  projectId: string,
  role: MembershipRole,
): Promise<void> {
  if (WRITE_ROLES.includes(role)) return;
  const allowed = await hasProjectMembership(db, userId, projectId);
  if (!allowed) {
    throw new DomainError('FORBIDDEN', 'You do not have access to this project');
  }
}

export async function requireOrgMembership(db: Database, userId: string, organizationId: string) {
  const rows = await db
    .select({
      membership: organizationMemberships,
      organization: organizations,
    })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.userId, userId),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new DomainError('FORBIDDEN', 'You do not have access to this organization');
  }
  return row;
}

export async function requireOrgWriteAccess(db: Database, userId: string, organizationId: string) {
  const membership = await requireOrgMembership(db, userId, organizationId);
  if (!WRITE_ROLES.includes(membership.membership.role)) {
    throw new DomainError('FORBIDDEN', 'Insufficient organization permissions');
  }
  return membership;
}

export async function requireProjectAccess(db: Database, userId: string, projectId: string) {
  const rows = await db
    .select({
      project: projects,
      membership: organizationMemberships,
      organization: organizations,
    })
    .from(projects)
    .innerJoin(organizations, eq(organizations.id, projects.organizationId))
    .innerJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.organizationId, projects.organizationId),
        eq(organizationMemberships.userId, userId),
      ),
    )
    .where(eq(projects.id, projectId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new DomainError('FORBIDDEN', 'You do not have access to this project');
  }
  await assertMemberProjectGrant(db, userId, projectId, row.membership.role);
  return row;
}

export async function requireProjectWriteAccess(db: Database, userId: string, projectId: string) {
  const access = await requireProjectAccess(db, userId, projectId);
  if (!WRITE_ROLES.includes(access.membership.role)) {
    throw new DomainError('FORBIDDEN', 'Insufficient project permissions');
  }
  return access;
}

export async function requireWorkspaceAccess(db: Database, userId: string, workspaceId: string) {
  const rows = await db
    .select({
      workspace: workspaces,
      project: projects,
      membership: organizationMemberships,
      organization: organizations,
    })
    .from(workspaces)
    .innerJoin(projects, eq(projects.id, workspaces.projectId))
    .innerJoin(organizations, eq(organizations.id, projects.organizationId))
    .innerJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.organizationId, projects.organizationId),
        eq(organizationMemberships.userId, userId),
      ),
    )
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new DomainError('FORBIDDEN', 'You do not have access to this workspace');
  }
  await assertMemberProjectGrant(db, userId, row.project.id, row.membership.role);
  return row;
}

export async function userCanAccessProject(
  db: Database,
  userId: string,
  projectId: string,
): Promise<boolean> {
  try {
    await requireProjectAccess(db, userId, projectId);
    return true;
  } catch (error) {
    if (error instanceof DomainError && error.code === 'FORBIDDEN') return false;
    throw error;
  }
}

export async function requireWorkspaceWriteAccess(
  db: Database,
  userId: string,
  workspaceId: string,
) {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);
  if (!WRITE_ROLES.includes(access.membership.role)) {
    throw new DomainError('FORBIDDEN', 'Insufficient workspace permissions');
  }
  return access;
}

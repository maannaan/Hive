import { and, eq } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { projectMemberships, projects } from '@hive/database';
import { assertNonEmptyName, DomainError } from '@hive/domain';
import { requireOrgMembership, requireOrgWriteAccess } from './authorization.js';
import { writeAuditEvent } from './audit.js';
import { serializeProject } from './serialize.js';

export async function createProject(
  db: Database,
  userId: string,
  organizationId: string,
  input: { name: string; description?: string },
) {
  assertNonEmptyName(input.name, 'project name');
  await requireOrgWriteAccess(db, userId, organizationId);

  const [project] = await db
    .insert(projects)
    .values({
      organizationId,
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
    })
    .returning();

  if (!project) {
    throw new DomainError('VALIDATION_ERROR', 'Failed to create project');
  }

  await writeAuditEvent(db, {
    action: 'project.created',
    resourceType: 'project',
    resourceId: project.id,
    actorUserId: userId,
    organizationId,
    projectId: project.id,
    metadata: { name: project.name },
  });

  return serializeProject(project);
}

export async function listProjectsForOrganization(
  db: Database,
  userId: string,
  organizationId: string,
) {
  const access = await requireOrgMembership(db, userId, organizationId);
  if (access.membership.role === 'owner' || access.membership.role === 'admin') {
    const rows = await db
      .select()
      .from(projects)
      .where(eq(projects.organizationId, organizationId));
    return rows.map(serializeProject);
  }
  const rows = await db
    .select({ project: projects })
    .from(projectMemberships)
    .innerJoin(projects, eq(projects.id, projectMemberships.projectId))
    .where(and(eq(projectMemberships.userId, userId), eq(projects.organizationId, organizationId)));
  return rows.map((row) => serializeProject(row.project));
}

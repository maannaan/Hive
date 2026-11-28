import { eq } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { organizationMemberships, organizations } from '@hive/database';
import { assertNonEmptyName, DomainError } from '@hive/domain';
import { writeAuditEvent } from './audit.js';
import { serializeOrganization } from './serialize.js';

export async function createOrganization(db: Database, userId: string, name: string) {
  assertNonEmptyName(name, 'organization name');

  const [org] = await db.insert(organizations).values({ name }).returning();
  if (!org) {
    throw new DomainError('VALIDATION_ERROR', 'Failed to create organization');
  }

  await db.insert(organizationMemberships).values({
    organizationId: org.id,
    userId,
    role: 'owner',
  });

  await writeAuditEvent(db, {
    action: 'organization.created',
    resourceType: 'organization',
    resourceId: org.id,
    actorUserId: userId,
    organizationId: org.id,
    metadata: { name: org.name },
  });

  return serializeOrganization(org, 'owner');
}

export async function listOrganizationsForUser(db: Database, userId: string) {
  const rows = await db
    .select({
      organization: organizations,
      role: organizationMemberships.role,
    })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(eq(organizationMemberships.userId, userId));

  return rows.map((row) => serializeOrganization(row.organization, row.role));
}

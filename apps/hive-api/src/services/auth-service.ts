import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  actionApprovals,
  organizationMemberships,
  organizations,
  projectMemberships,
  projects,
  userApiTokens,
  users,
  workItems,
} from '@hive/database';
import { DomainError } from '@hive/domain';
import { writeAuditEvent } from './audit.js';
import {
  generateUserToken,
  hashOpaqueSecret,
  hashPassword,
  verifyPassword,
} from '../security/crypto.js';
import { serializeUser } from './serialize.js';

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30;

export async function registerUser(
  db: Database,
  input: { email: string; displayName: string; password: string },
) {
  const email = input.email.toLowerCase();
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) {
    throw new DomainError('CONFLICT', 'An account with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);
  const [user] = await db
    .insert(users)
    .values({
      email,
      displayName: input.displayName,
      passwordHash,
    })
    .returning();

  if (!user) {
    throw new DomainError('VALIDATION_ERROR', 'Failed to create user');
  }

  const token = generateUserToken();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
  await db.insert(userApiTokens).values({
    userId: user.id,
    tokenHash: hashOpaqueSecret(token),
    label: 'registration',
    expiresAt,
  });

  await writeAuditEvent(db, {
    action: 'user.registered',
    resourceType: 'user',
    resourceId: user.id,
    actorUserId: user.id,
    metadata: { email: user.email },
  });

  return {
    user: serializeUser(user),
    token,
    tokenType: 'Bearer' as const,
  };
}

export async function loginUser(db: Database, input: { email: string; password: string }) {
  const email = input.email.toLowerCase();
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];
  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    throw new DomainError('UNAUTHORIZED', 'Invalid email or password');
  }

  const token = generateUserToken();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
  await db.insert(userApiTokens).values({
    userId: user.id,
    tokenHash: hashOpaqueSecret(token),
    label: 'login',
    expiresAt,
  });

  await writeAuditEvent(db, {
    action: 'user.login',
    resourceType: 'user',
    resourceId: user.id,
    actorUserId: user.id,
  });

  return {
    user: serializeUser(user),
    token,
    tokenType: 'Bearer' as const,
  };
}

export async function resolveUserFromBearer(db: Database, bearerToken: string) {
  const tokenHash = hashOpaqueSecret(bearerToken);
  const rows = await db
    .select({
      tokenId: userApiTokens.id,
      userId: userApiTokens.userId,
      expiresAt: userApiTokens.expiresAt,
      revokedAt: userApiTokens.revokedAt,
      email: users.email,
      displayName: users.displayName,
      createdAt: users.createdAt,
    })
    .from(userApiTokens)
    .innerJoin(users, eq(users.id, userApiTokens.userId))
    .where(and(eq(userApiTokens.tokenHash, tokenHash), isNull(userApiTokens.revokedAt)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new DomainError('UNAUTHORIZED', 'Invalid or revoked credentials');
  }
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
    throw new DomainError('UNAUTHORIZED', 'Credentials expired');
  }

  return {
    id: row.userId,
    email: row.email,
    displayName: row.displayName,
    createdAt: row.createdAt,
  };
}

export async function exportUserAccount(db: Database, userId: string) {
  const userRows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = userRows[0];
  if (!user) {
    throw new DomainError('NOT_FOUND', 'User not found');
  }

  const orgRows = await db
    .select({
      organizationId: organizationMemberships.organizationId,
      organizationName: organizations.name,
      role: organizationMemberships.role,
    })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(eq(organizationMemberships.userId, userId));

  const projectMemberRows = await db
    .select({
      projectId: projectMemberships.projectId,
      projectName: projects.name,
      organizationId: projects.organizationId,
      role: projectMemberships.role,
    })
    .from(projectMemberships)
    .innerJoin(projects, eq(projects.id, projectMemberships.projectId))
    .where(eq(projectMemberships.userId, userId));

  const ownedOrgIds = orgRows
    .filter((row) => row.role === 'owner')
    .map((row) => row.organizationId);
  const ownedProjectIds = projectMemberRows
    .filter((row) => row.role === 'owner')
    .map((row) => row.projectId);

  const ownedByOrg =
    ownedOrgIds.length > 0
      ? await db.select().from(projects).where(inArray(projects.organizationId, ownedOrgIds))
      : [];
  const ownedByProject =
    ownedProjectIds.length > 0
      ? await db.select().from(projects).where(inArray(projects.id, ownedProjectIds))
      : [];

  const ownedById = new Map<string, (typeof ownedByOrg)[number]>();
  for (const project of [...ownedByOrg, ...ownedByProject]) {
    ownedById.set(project.id, project);
  }

  return {
    exportedAt: new Date().toISOString(),
    user: serializeUser(user),
    memberships: {
      organizations: orgRows,
      projects: projectMemberRows,
    },
    ownedProjects: [...ownedById.values()].map((project) => ({
      id: project.id,
      organizationId: project.organizationId,
      name: project.name,
      description: project.description,
      createdAt: project.createdAt.toISOString(),
    })),
  };
}

export async function deleteUserAccount(db: Database, userId: string) {
  return db.transaction(async (tx) => {
    const userRows = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!userRows[0]) {
      throw new DomainError('NOT_FOUND', 'User not found');
    }

    const now = new Date();

    // Revoke any unused approvals requested by this user while preserving used approvals & drafts.
    await tx
      .update(actionApprovals)
      .set({ revokedAt: now })
      .where(
        and(
          eq(actionApprovals.requestedByUserId, userId),
          isNull(actionApprovals.usedAt),
          isNull(actionApprovals.revokedAt),
        ),
      );

    // Reassign work items owned by this user to an active org owner/admin if one exists, else null.
    const ownedWorkItems = await tx
      .select({ id: workItems.id, organizationId: workItems.organizationId })
      .from(workItems)
      .where(eq(workItems.ownerUserId, userId));

    const fallbackOwnerByOrg = new Map<string, string | null>();
    for (const item of ownedWorkItems) {
      if (!fallbackOwnerByOrg.has(item.organizationId)) {
        const candidates = await tx
          .select({ userId: organizationMemberships.userId })
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, item.organizationId),
              ne(organizationMemberships.userId, userId),
              inArray(organizationMemberships.role, ['owner', 'admin']),
            ),
          )
          .limit(1);
        fallbackOwnerByOrg.set(item.organizationId, candidates[0]?.userId ?? null);
      }
      await tx
        .update(workItems)
        .set({ ownerUserId: fallbackOwnerByOrg.get(item.organizationId) ?? null, updatedAt: now })
        .where(eq(workItems.id, item.id));
    }

    await tx.delete(userApiTokens).where(eq(userApiTokens.userId, userId));
    await tx.delete(organizationMemberships).where(eq(organizationMemberships.userId, userId));
    await tx.delete(projectMemberships).where(eq(projectMemberships.userId, userId));

    await writeAuditEvent(tx as unknown as Database, {
      action: 'user.deleted',
      resourceType: 'user',
      resourceId: userId,
      actorUserId: userId,
      metadata: { deletedUserId: userId },
    });

    await tx.delete(users).where(eq(users.id, userId));

    return {
      deleted: true as const,
      userId,
    };
  });
}

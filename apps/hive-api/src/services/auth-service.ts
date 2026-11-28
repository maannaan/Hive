import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { userApiTokens, users } from '@hive/database';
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

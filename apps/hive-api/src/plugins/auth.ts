import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { DomainError } from '@hive/domain';
import { resolveUserFromBearer } from '../services/auth-service.js';
import { resolveWorkspaceFromCredential } from '../services/workspaces.js';

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
};

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
    workspaceCredential?: string;
  }
}

function extractBearer(authorization: string | undefined): string {
  if (!authorization) {
    throw new DomainError('UNAUTHORIZED', 'Missing Authorization bearer token');
  }
  const [scheme, token] = authorization.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) {
    throw new DomainError('UNAUTHORIZED', 'Authorization header must be Bearer token');
  }
  return token;
}

export async function requireUserAuth(request: FastifyRequest, _reply: FastifyReply) {
  const token = extractBearer(request.headers.authorization);
  request.authUser = await resolveUserFromBearer(request.server.database.db, token);
}

export async function requireWorkspaceAuth(request: FastifyRequest, _reply: FastifyReply) {
  const token = extractBearer(request.headers.authorization);
  // Validate credential exists/unrevoked; route checks workspace id match.
  await resolveWorkspaceFromCredential(request.server.database.db, token);
  request.workspaceCredential = token;
}

export async function registerAuthGuards(_app: FastifyInstance) {
  // Guards are exported functions used as route preHandlers.
}

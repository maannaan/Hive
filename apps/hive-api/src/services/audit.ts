import type { Database } from '@hive/database';
import { auditEvents } from '@hive/database';

export async function writeAuditEvent(
  db: Database,
  input: {
    action: string;
    resourceType: string;
    resourceId?: string;
    actorUserId?: string;
    organizationId?: string;
    projectId?: string;
    workspaceId?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(auditEvents).values({
    action: input.action,
    resourceType: input.resourceType,
    ...(input.resourceId !== undefined ? { resourceId: input.resourceId } : {}),
    ...(input.actorUserId !== undefined ? { actorUserId: input.actorUserId } : {}),
    ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    ...(input.workspaceId !== undefined ? { workspaceId: input.workspaceId } : {}),
    metadata: input.metadata ?? {},
  });
}

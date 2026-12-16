import { and, eq } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  graphEdges,
  graphNodes,
  projectContextShares,
  workspaceContextItems,
  workspaces,
} from '@hive/database';
import {
  dependencyReferences,
  DomainError,
  isShareDiscoverable,
  normalizeWorkspacePermissions,
} from '@hive/domain';
import { requireProjectAccess, requireProjectWriteAccess } from './authorization.js';

const MAX_DEPENDENCY_DEPTH = 5;

type DiscoverableItem = {
  contextItemId: string;
  relativePath: string | null;
  contentText: string;
};

async function loadDiscoverableItems(db: Database, projectId: string): Promise<DiscoverableItem[]> {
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
    .where(eq(projectContextShares.projectId, projectId));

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
    .map((row) => ({
      contextItemId: row.item.id,
      relativePath: row.item.relativePath,
      contentText: row.item.contentText ?? '',
    }));
}

export async function refreshProjectDependencies(db: Database, userId: string, projectId: string) {
  const access = await requireProjectWriteAccess(db, userId, projectId);
  const items = await loadDiscoverableItems(db, projectId);
  const references = dependencyReferences(items);
  const involved = new Set<string>();
  for (const reference of references) {
    involved.add(reference.fromContextItemId);
    involved.add(reference.toContextItemId);
  }

  await db.delete(graphEdges).where(eq(graphEdges.projectId, projectId));
  await db.delete(graphNodes).where(eq(graphNodes.projectId, projectId));

  const nodeIdByItem = new Map<string, string>();
  for (const item of items) {
    if (!involved.has(item.contextItemId)) continue;
    const [node] = await db
      .insert(graphNodes)
      .values({
        organizationId: access.project.organizationId,
        projectId,
        contextItemId: item.contextItemId,
        label: item.relativePath ?? item.contextItemId,
      })
      .returning();
    if (node) nodeIdByItem.set(item.contextItemId, node.id);
  }

  let edgeCount = 0;
  for (const reference of references) {
    const fromNodeId = nodeIdByItem.get(reference.fromContextItemId);
    const toNodeId = nodeIdByItem.get(reference.toContextItemId);
    if (!fromNodeId || !toNodeId) continue;
    await db.insert(graphEdges).values({
      organizationId: access.project.organizationId,
      projectId,
      fromNodeId,
      toNodeId,
      kind: 'depends_on',
    });
    edgeCount += 1;
  }

  return { edgeCount };
}

export async function listProjectDependents(
  db: Database,
  userId: string,
  projectId: string,
  contextItemId: string,
) {
  await requireProjectAccess(db, userId, projectId);
  const items = await loadDiscoverableItems(db, projectId);
  const readable = new Set(items.map((item) => item.contextItemId));
  if (!readable.has(contextItemId)) {
    throw new DomainError('NOT_FOUND', 'Context item not found');
  }

  const nodes = await db
    .select()
    .from(graphNodes)
    .where(and(eq(graphNodes.projectId, projectId), eq(graphNodes.contextItemId, contextItemId)));
  const start = nodes[0];
  if (!start) return { contextItemId, dependents: [] };

  const projectNodes = await db
    .select()
    .from(graphNodes)
    .where(eq(graphNodes.projectId, projectId));
  const edges = await db.select().from(graphEdges).where(eq(graphEdges.projectId, projectId));
  const byId = new Map(projectNodes.map((node) => [node.id, node]));

  const dependents: Array<{ contextItemId: string; label: string; depth: number }> = [];
  const seen = new Set<string>([start.id]);
  let frontier = [start.id];
  for (let depth = 1; depth <= MAX_DEPENDENCY_DEPTH && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const nodeId of frontier) {
      for (const edge of edges) {
        if (edge.kind !== 'depends_on' || edge.toNodeId !== nodeId) continue;
        if (seen.has(edge.fromNodeId)) continue;
        seen.add(edge.fromNodeId);
        const node = byId.get(edge.fromNodeId);
        if (!node || !readable.has(node.contextItemId)) continue;
        dependents.push({ contextItemId: node.contextItemId, label: node.label, depth });
        next.push(node.id);
      }
    }
    frontier = next;
  }

  return { contextItemId, dependents };
}

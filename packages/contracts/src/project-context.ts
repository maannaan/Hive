import { z } from 'zod';
import { ContextItemTypeSchema } from './context.js';
import { WorkspaceStatusSchema } from './identity.js';

export const ProjectShareStatusSchema = z.enum(['active', 'removed', 'stale']);

export const SharedProjectContextItemSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  organizationId: z.string().uuid(),
  sourceWorkspaceId: z.string().uuid(),
  sourceWorkspaceName: z.string(),
  sourceWorkspaceStatus: WorkspaceStatusSchema,
  sourceContextItemId: z.string().uuid(),
  itemType: ContextItemTypeSchema,
  sourceItemKey: z.string(),
  relativePath: z.string().nullable(),
  contentHash: z.string(),
  status: ProjectShareStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  contentText: z.string().nullable().optional(),
});

export const ListSharedProjectContextQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListSharedProjectContextResponseSchema = z.object({
  items: z.array(SharedProjectContextItemSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const GetSharedProjectContextResponseSchema = z.object({
  item: SharedProjectContextItemSchema,
});

export const SharedProjectContextStatusResponseSchema = z.object({
  projectId: z.string().uuid(),
  discoverableCount: z.number().int().nonnegative(),
  removedCount: z.number().int().nonnegative(),
  staleCount: z.number().int().nonnegative(),
  byWorkspace: z.array(
    z.object({
      workspaceId: z.string().uuid(),
      workspaceName: z.string(),
      discoverableCount: z.number().int().nonnegative(),
    }),
  ),
});

export const RemoveSharedProjectContextResponseSchema = z.object({
  ok: z.literal(true),
  affected: z.number().int().nonnegative(),
});

export const ReshareProjectContextRequestSchema = z.object({
  sourceContextItemId: z.string().uuid(),
});

export const ReshareProjectContextResponseSchema = z.object({
  item: SharedProjectContextItemSchema,
});

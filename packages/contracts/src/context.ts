import { z } from 'zod';
import { WorkspacePermissionsSchema, WorkspaceStatusSchema } from './identity.js';

export const ContextItemTypeSchema = z.enum([
  'workspace_metadata',
  'file_inventory',
  'git_status',
  'document',
  'config',
]);

export const ContextItemStatusSchema = z.enum(['active', 'deleted', 'revoked']);

export const ContextManifestItemSchema = z.object({
  itemType: ContextItemTypeSchema,
  relativePath: z.string().max(2000).nullable(),
  contentHash: z.string().min(16).max(128),
  mimeOrKind: z.string().max(200).optional(),
  byteSize: z
    .number()
    .int()
    .nonnegative()
    .max(1024 * 1024)
    .optional(),
  contentText: z
    .string()
    .max(256 * 1024)
    .optional(),
});

export type ContextManifestItem = z.infer<typeof ContextManifestItemSchema>;

export const ContextPreviewRequestSchema = z.object({
  localRootName: z.string().trim().min(1).max(255),
  connectorVersion: z.string().trim().min(1).max(64),
  items: z.array(ContextManifestItemSchema).max(5000),
  scanComplete: z.literal(true),
});

export const ContextPreviewResponseSchema = z.object({
  syncRunId: z.string().uuid(),
  manifestHash: z.string().min(16),
  acceptedCount: z.number().int().nonnegative(),
  rejected: z.array(
    z.object({
      itemType: ContextItemTypeSchema,
      relativePath: z.string().nullable(),
      reason: z.string(),
    }),
  ),
  expiresAt: z.string().datetime(),
});

export const ContextApprovalRequestSchema = z.object({
  syncRunId: z.string().uuid(),
  manifestHash: z.string().min(16),
});

export const ContextApprovalResponseSchema = z.object({
  approvalId: z.string().uuid(),
  approvalToken: z.string().min(1),
  expiresAt: z.string().datetime(),
});

export const ContextDeletionEntrySchema = z.object({
  itemType: ContextItemTypeSchema,
  relativePath: z.string().max(2000).nullable(),
});

export const ContextSyncRequestSchema = z.object({
  syncRunId: z.string().uuid(),
  approvalId: z.string().uuid(),
  approvalToken: z.string().min(1),
  manifestHash: z.string().min(16),
  scanComplete: z.literal(true),
  items: z.array(ContextManifestItemSchema).max(5000),
  deletionManifest: z.array(ContextDeletionEntrySchema).max(5000).default([]),
  localRootName: z.string().trim().min(1).max(255),
  connectorVersion: z.string().trim().min(1).max(64),
});

export const ContextSyncResponseSchema = z.object({
  syncRunId: z.string().uuid(),
  upserted: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  status: z.enum(['succeeded', 'partial', 'failed']),
});

export const ContextItemSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  projectId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  itemType: ContextItemTypeSchema,
  relativePath: z.string().nullable(),
  contentHash: z.string(),
  mimeOrKind: z.string().nullable(),
  byteSize: z.number().int().nullable(),
  status: ContextItemStatusSchema,
  permissionScope: WorkspacePermissionsSchema,
  connectorVersion: z.string().nullable(),
  capturedAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  contentText: z.string().nullable().optional(),
});

export const ListContextItemsResponseSchema = z.object({
  items: z.array(ContextItemSchema),
});

export const GetContextItemResponseSchema = z.object({
  item: ContextItemSchema,
});

export const SyncStatusResponseSchema = z.object({
  workspaceId: z.string().uuid(),
  workspaceStatus: WorkspaceStatusSchema,
  localRootName: z.string().nullable(),
  connectorVersion: z.string().nullable(),
  lastSyncAt: z.string().datetime().nullable(),
  activeItemCount: z.number().int().nonnegative(),
  lastSyncRunStatus: z.enum(['previewed', 'approved', 'succeeded', 'failed', 'partial']).nullable(),
});

export const ContextActionResponseSchema = z.object({
  ok: z.literal(true),
  affected: z.number().int().nonnegative(),
});

export const DisconnectResponseSchema = z.object({
  ok: z.literal(true),
  workspaceStatus: WorkspaceStatusSchema,
});

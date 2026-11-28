import { createHash } from 'node:crypto';
import { DomainError } from './errors.js';
import type { WorkspacePermissions, WorkspaceStatus } from './types.js';

export type ContextItemType =
  'workspace_metadata' | 'file_inventory' | 'git_status' | 'document' | 'config';

export type ContextItemStatus = 'active' | 'deleted' | 'revoked';

export type SyncRunStatus = 'previewed' | 'approved' | 'succeeded' | 'failed' | 'partial';

export interface ContextManifestItem {
  itemType: ContextItemType;
  relativePath: string | null;
  contentHash: string;
}

export interface ContextPermissionRequirements {
  allowInboundSync: true;
  shareContext?: true;
  shareFiles?: true;
}

export function requirementsForItemType(itemType: ContextItemType): {
  needsShareContext: boolean;
  needsShareFiles: boolean;
} {
  switch (itemType) {
    case 'document':
    case 'config':
      return { needsShareContext: true, needsShareFiles: true };
    case 'workspace_metadata':
    case 'file_inventory':
    case 'git_status':
      return { needsShareContext: true, needsShareFiles: false };
    default: {
      const _exhaustive: never = itemType;
      return _exhaustive;
    }
  }
}

export function assertWorkspaceCanSync(
  status: WorkspaceStatus,
  permissions: WorkspacePermissions,
): void {
  if (status !== 'active') {
    throw new DomainError('FORBIDDEN', `Workspace cannot sync in status ${status}`);
  }
  if (!permissions.allowInboundSync) {
    throw new DomainError('FORBIDDEN', 'Workspace allowInboundSync permission is disabled');
  }
}

export function assertItemAllowedByPermissions(
  itemType: ContextItemType,
  permissions: WorkspacePermissions,
): void {
  const req = requirementsForItemType(itemType);
  if (req.needsShareContext && !permissions.shareContext) {
    throw new DomainError('FORBIDDEN', `Item type ${itemType} requires shareContext`);
  }
  if (req.needsShareFiles && !permissions.shareFiles) {
    throw new DomainError('FORBIDDEN', `Item type ${itemType} requires shareFiles`);
  }
}

export function canonicalManifestPayload(input: {
  workspaceId: string;
  permissionScope: WorkspacePermissions;
  items: ContextManifestItem[];
}): string {
  const items = [...input.items].sort((a, b) => {
    const left = `${a.itemType}:${a.relativePath ?? ''}:${a.contentHash}`;
    const right = `${b.itemType}:${b.relativePath ?? ''}:${b.contentHash}`;
    return left.localeCompare(right);
  });
  return JSON.stringify({
    workspaceId: input.workspaceId,
    permissionScope: {
      shareContext: input.permissionScope.shareContext,
      shareFiles: input.permissionScope.shareFiles,
      shareCommands: input.permissionScope.shareCommands,
      allowInboundSync: input.permissionScope.allowInboundSync,
      shareToProject: input.permissionScope.shareToProject,
    },
    items,
  });
}

export function computeManifestHash(input: {
  workspaceId: string;
  permissionScope: WorkspacePermissions;
  items: ContextManifestItem[];
}): string {
  return createHash('sha256').update(canonicalManifestPayload(input)).digest('hex');
}

export function itemKey(itemType: ContextItemType, relativePath: string | null): string {
  return `${itemType}:${relativePath ?? ''}`;
}

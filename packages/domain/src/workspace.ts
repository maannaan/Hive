import { DomainError } from './errors.js';
import {
  DEFAULT_WORKSPACE_PERMISSIONS,
  type WorkspacePermissions,
  type WorkspaceStatus,
} from './types.js';

export { DEFAULT_WORKSPACE_PERMISSIONS };

export function restrictiveWorkspacePermissions(): WorkspacePermissions {
  return { ...DEFAULT_WORKSPACE_PERMISSIONS };
}

export function assertWorkspaceCanEnroll(status: WorkspaceStatus): void {
  if (status === 'revoked') {
    throw new DomainError('FORBIDDEN', 'Revoked workspaces cannot be enrolled');
  }
  if (status === 'disabled') {
    throw new DomainError('FORBIDDEN', 'Disabled workspaces cannot be enrolled');
  }
}

export function assertWorkspaceActiveForHeartbeat(status: WorkspaceStatus): void {
  if (status !== 'active') {
    throw new DomainError('FORBIDDEN', `Workspace heartbeat rejected for status ${status}`);
  }
}

export function mergeWorkspacePermissions(
  current: WorkspacePermissions,
  patch: {
    shareContext?: boolean | undefined;
    shareFiles?: boolean | undefined;
    shareCommands?: boolean | undefined;
    allowInboundSync?: boolean | undefined;
    shareToProject?: boolean | undefined;
  },
): WorkspacePermissions {
  return {
    shareContext: patch.shareContext ?? current.shareContext,
    shareFiles: patch.shareFiles ?? current.shareFiles,
    shareCommands: patch.shareCommands ?? current.shareCommands,
    allowInboundSync: patch.allowInboundSync ?? current.allowInboundSync,
    shareToProject: patch.shareToProject ?? current.shareToProject,
  };
}

/** Normalize permissions read from JSONB that may predate shareToProject. */
export function normalizeWorkspacePermissions(
  raw: Partial<WorkspacePermissions> | null | undefined,
): WorkspacePermissions {
  return {
    ...DEFAULT_WORKSPACE_PERMISSIONS,
    ...raw,
    shareToProject: raw?.shareToProject ?? false,
  };
}

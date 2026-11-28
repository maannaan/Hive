import { DomainError } from './errors.js';
import {
  DEFAULT_WORKSPACE_PERMISSIONS,
  type WorkspacePermissions,
  type WorkspaceStatus,
} from './types.js';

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
  },
): WorkspacePermissions {
  return {
    shareContext: patch.shareContext ?? current.shareContext,
    shareFiles: patch.shareFiles ?? current.shareFiles,
    shareCommands: patch.shareCommands ?? current.shareCommands,
    allowInboundSync: patch.allowInboundSync ?? current.allowInboundSync,
  };
}

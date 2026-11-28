export type TaskStatus = 'draft' | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export type MembershipRole = 'owner' | 'admin' | 'member';

export type WorkspaceStatus = 'pending_enrollment' | 'active' | 'disabled' | 'revoked';

export interface WorkspacePermissions {
  shareContext: boolean;
  shareFiles: boolean;
  shareCommands: boolean;
  allowInboundSync: boolean;
  /** Opt-in: active local context may appear in project-level discovery. */
  shareToProject: boolean;
}

export const DEFAULT_WORKSPACE_PERMISSIONS: WorkspacePermissions = {
  shareContext: false,
  shareFiles: false,
  shareCommands: false,
  allowInboundSync: false,
  shareToProject: false,
};

export type ProjectShareStatus = 'active' | 'removed' | 'stale';

export interface Organization {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationMembership {
  id: string;
  organizationId: string;
  userId: string;
  role: MembershipRole;
  createdAt: Date;
  updatedAt: Date;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Workspace {
  id: string;
  projectId: string;
  name: string;
  status: WorkspaceStatus;
  permissions: WorkspacePermissions;
  lastSeenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Task {
  id: string;
  projectId: string;
  workspaceId: string | null;
  name: string;
  status: TaskStatus;
  temporalWorkflowId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskEvent {
  id: string;
  taskId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: Date;
}

export interface AuditEvent {
  id: string;
  actorUserId: string | null;
  organizationId: string | null;
  projectId: string | null;
  workspaceId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

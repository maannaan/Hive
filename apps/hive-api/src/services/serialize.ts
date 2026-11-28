import {
  normalizeWorkspacePermissions,
  type MembershipRole,
  type Workspace,
  type WorkspacePermissions,
} from '@hive/domain';

export function toIso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

export function serializeUser(user: {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    createdAt: user.createdAt.toISOString(),
  };
}

export function serializeOrganization(
  org: { id: string; name: string; createdAt: Date; updatedAt: Date },
  role: MembershipRole,
) {
  return {
    id: org.id,
    name: org.name,
    role,
    createdAt: org.createdAt.toISOString(),
    updatedAt: org.updatedAt.toISOString(),
  };
}

export function serializeProject(project: {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: project.id,
    organizationId: project.organizationId,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function serializeWorkspace(workspace: {
  id: string;
  projectId: string;
  name: string;
  status: Workspace['status'];
  permissions: WorkspacePermissions;
  lastSeenAt: Date | null;
  localRootName?: string | null;
  lastSyncAt?: Date | null;
  connectorVersion?: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: workspace.id,
    projectId: workspace.projectId,
    name: workspace.name,
    status: workspace.status,
    permissions: normalizeWorkspacePermissions(workspace.permissions),
    lastSeenAt: toIso(workspace.lastSeenAt),
    localRootName: workspace.localRootName ?? null,
    lastSyncAt: toIso(workspace.lastSyncAt ?? null),
    connectorVersion: workspace.connectorVersion ?? null,
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
  };
}

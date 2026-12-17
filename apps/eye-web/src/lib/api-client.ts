import {
  AuthTokenResponseSchema,
  ContextActionResponseSchema,
  ContextAnswerResponseSchema,
  ActionApprovalResponseSchema,
  ActionDraftResponseSchema,
  DependencyImpactResponseSchema,
  RefreshDependenciesResponseSchema,
  ListActivityResponseSchema,
  ListProjectInvitationsResponseSchema,
  ListWorkItemsResponseSchema,
  ProjectInvitationResponseSchema,
  WorkItemResponseSchema,
  ContextPlanResponseSchema,
  ContextPackResponseSchema,
  ContextQueryResponseSchema,
  ContextSearchResponseSchema,
  CreateOrganizationResponseSchema,
  CreateProjectResponseSchema,
  GetWorkspaceResponseSchema,
  ListContextItemsResponseSchema,
  ListOrganizationsResponseSchema,
  ListProjectsResponseSchema,
  ListSharedProjectContextResponseSchema,
  ListWorkspacesResponseSchema,
  RegisterWorkspaceResponseSchema,
  RemoveSharedProjectContextResponseSchema,
  ReshareProjectContextResponseSchema,
  SharedProjectContextStatusResponseSchema,
  SyncStatusResponseSchema,
  UpdateWorkspacePermissionsResponseSchema,
  WorkspaceActionResponseSchema,
  WorkspacePermissionsSchema,
  type WorkspacePermissions,
} from '@hive/contracts';
import { getHiveApiUrl } from './hive-api';
import { getStoredToken } from './session';

async function apiFetch(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${getHiveApiUrl()}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  const json: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof json === 'object' &&
      json &&
      'message' in json &&
      typeof (json as { message: unknown }).message === 'string'
        ? (json as { message: string }).message
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return json;
}

export async function registerAccount(input: {
  email: string;
  displayName: string;
  password: string;
}) {
  return AuthTokenResponseSchema.parse(
    await apiFetch('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  );
}

export async function loginAccount(input: { email: string; password: string }) {
  return AuthTokenResponseSchema.parse(
    await apiFetch('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  );
}

export async function listOrganizations() {
  return ListOrganizationsResponseSchema.parse(await apiFetch('/api/v1/organizations'));
}

export async function createOrganization(name: string) {
  return CreateOrganizationResponseSchema.parse(
    await apiFetch('/api/v1/organizations', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  );
}

export async function listProjects(organizationId: string) {
  return ListProjectsResponseSchema.parse(
    await apiFetch(`/api/v1/organizations/${organizationId}/projects`),
  );
}

export async function createProject(organizationId: string, name: string, description?: string) {
  return CreateProjectResponseSchema.parse(
    await apiFetch(`/api/v1/organizations/${organizationId}/projects`, {
      method: 'POST',
      body: JSON.stringify({
        name,
        ...(description ? { description } : {}),
      }),
    }),
  );
}

export async function listWorkspaces(projectId: string) {
  return ListWorkspacesResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/workspaces`),
  );
}

export async function registerWorkspace(projectId: string, name: string) {
  return RegisterWorkspaceResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/workspaces`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  );
}

export async function getWorkspace(workspaceId: string) {
  return GetWorkspaceResponseSchema.parse(await apiFetch(`/api/v1/workspaces/${workspaceId}`));
}

export async function updateWorkspacePermissions(
  workspaceId: string,
  permissions: Partial<WorkspacePermissions>,
) {
  WorkspacePermissionsSchema.partial().parse(permissions);
  return UpdateWorkspacePermissionsResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/permissions`, {
      method: 'PATCH',
      body: JSON.stringify({ permissions }),
    }),
  );
}

export async function revokeWorkspace(workspaceId: string) {
  return WorkspaceActionResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/revoke`, {
      method: 'POST',
    }),
  );
}

export async function disableWorkspace(workspaceId: string) {
  return WorkspaceActionResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/disable`, {
      method: 'POST',
    }),
  );
}

export async function getWorkspaceSyncStatus(workspaceId: string) {
  return SyncStatusResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/sync-status`),
  );
}

export async function listWorkspaceContext(workspaceId: string) {
  return ListContextItemsResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/context`),
  );
}

export async function deleteContextItem(itemId: string) {
  return ContextActionResponseSchema.parse(
    await apiFetch(`/api/v1/context/${itemId}`, {
      method: 'DELETE',
    }),
  );
}

export async function clearWorkspaceContext(workspaceId: string) {
  return ContextActionResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/context`, {
      method: 'DELETE',
    }),
  );
}

export async function listSharedProjectContext(projectId: string, limit = 50, offset = 0) {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return ListSharedProjectContextResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/shared-context?${params.toString()}`),
  );
}

export async function getSharedProjectContextStatus(projectId: string) {
  return SharedProjectContextStatusResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/shared-context-status`),
  );
}

export async function removeSharedProjectContext(projectId: string, shareId: string) {
  return RemoveSharedProjectContextResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/shared-context/${shareId}`, {
      method: 'DELETE',
    }),
  );
}

export async function reshareProjectContext(projectId: string, sourceContextItemId: string) {
  return ReshareProjectContextResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/shared-context/reshare`, {
      method: 'POST',
      body: JSON.stringify({ sourceContextItemId }),
    }),
  );
}

export async function searchProjectContext(
  projectId: string,
  query: string,
  options: { limit?: number; offset?: number; itemType?: string; sourceWorkspaceId?: string } = {},
) {
  const params = new URLSearchParams({
    q: query,
    limit: String(options.limit ?? 20),
    offset: String(options.offset ?? 0),
  });
  if (options.itemType) params.set('itemType', options.itemType);
  if (options.sourceWorkspaceId) params.set('sourceWorkspaceId', options.sourceWorkspaceId);
  return ContextSearchResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/context/search?${params.toString()}`),
  );
}

export async function searchWorkspaceContext(
  workspaceId: string,
  query: string,
  options: { limit?: number; offset?: number; itemType?: string } = {},
) {
  const params = new URLSearchParams({
    q: query,
    limit: String(options.limit ?? 20),
    offset: String(options.offset ?? 0),
  });
  if (options.itemType) params.set('itemType', options.itemType);
  return ContextSearchResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/context/search?${params.toString()}`),
  );
}

export async function queryProjectContextEvidence(
  projectId: string,
  query: string,
  options: { limit?: number; offset?: number; itemType?: string; sourceWorkspaceId?: string } = {},
) {
  return ContextQueryResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/context/query`, {
      method: 'POST',
      body: JSON.stringify({
        query,
        limit: options.limit ?? 20,
        offset: options.offset ?? 0,
        ...(options.itemType || options.sourceWorkspaceId
          ? {
              filters: {
                ...(options.itemType ? { itemType: options.itemType } : {}),
                ...(options.sourceWorkspaceId
                  ? { sourceWorkspaceId: options.sourceWorkspaceId }
                  : {}),
              },
            }
          : {}),
      }),
    }),
  );
}

export async function queryWorkspaceContextEvidence(
  workspaceId: string,
  query: string,
  options: { limit?: number; offset?: number; itemType?: string } = {},
) {
  return ContextQueryResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/context/query`, {
      method: 'POST',
      body: JSON.stringify({
        query,
        limit: options.limit ?? 20,
        offset: options.offset ?? 0,
        ...(options.itemType ? { filters: { itemType: options.itemType } } : {}),
      }),
    }),
  );
}

export async function assembleProjectContextPack(
  projectId: string,
  evidence: Array<{
    evidenceRef: { contextItemId: string; scope: 'project_shared'; shareId: string };
    expectedContentHash?: string;
  }>,
) {
  return ContextPackResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/context/assemble`, {
      method: 'POST',
      body: JSON.stringify({ evidence }),
    }),
  );
}

export async function answerProjectContext(
  projectId: string,
  question: string,
  evidence: Array<{
    evidenceRef: { contextItemId: string; scope: 'project_shared'; shareId: string };
    expectedContentHash?: string;
  }>,
) {
  return ContextAnswerResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/context/answer`, {
      method: 'POST',
      body: JSON.stringify({ question, evidence }),
    }),
  );
}

export async function planProjectContext(
  projectId: string,
  question: string,
  evidence: Array<{
    evidenceRef: { contextItemId: string; scope: 'project_shared'; shareId: string };
    expectedContentHash?: string;
  }>,
) {
  return ContextPlanResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/context/plan`, {
      method: 'POST',
      body: JSON.stringify({ question, evidence }),
    }),
  );
}

export async function requestProjectDraftApproval(
  projectId: string,
  planId: string,
  stepId: string,
) {
  return ActionApprovalResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/plans/${planId}/approvals`, {
      method: 'POST',
      body: JSON.stringify({ stepId }),
    }),
  );
}

export async function writeProjectDraft(projectId: string, planId: string, approvalId: string) {
  return ActionDraftResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/plans/${planId}/drafts`, {
      method: 'POST',
      body: JSON.stringify({ approvalId }),
    }),
  );
}

export async function listMyInvitations() {
  return ListProjectInvitationsResponseSchema.parse(await apiFetch('/api/v1/invitations'));
}

export async function inviteToProject(projectId: string, email: string) {
  return ProjectInvitationResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  );
}

export async function acceptProjectInvitation(invitationId: string) {
  return ProjectInvitationResponseSchema.parse(
    await apiFetch(`/api/v1/invitations/${invitationId}/accept`, { method: 'POST' }),
  );
}

export async function listProjectActivity(projectId: string) {
  return ListActivityResponseSchema.parse(await apiFetch(`/api/v1/projects/${projectId}/activity`));
}

export async function listProjectWorkItems(projectId: string) {
  return ListWorkItemsResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/work-items`),
  );
}

export async function createProjectWorkItem(projectId: string, title: string) {
  return WorkItemResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/work-items`, {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  );
}

export async function handoffProjectWorkItem(projectId: string, workItemId: string, email: string) {
  return WorkItemResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/work-items/${workItemId}/handoff`, {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  );
}

export async function refreshProjectDependencies(projectId: string) {
  return RefreshDependenciesResponseSchema.parse(
    await apiFetch(`/api/v1/projects/${projectId}/dependencies`, { method: 'POST' }),
  );
}

export async function listProjectDependents(projectId: string, contextItemId: string) {
  return DependencyImpactResponseSchema.parse(
    await apiFetch(
      `/api/v1/projects/${projectId}/dependencies?contextItemId=${encodeURIComponent(contextItemId)}`,
    ),
  );
}

export async function assembleWorkspaceContextPack(
  workspaceId: string,
  evidence: Array<{
    evidenceRef: { contextItemId: string; scope: 'workspace_local' };
    expectedContentHash?: string;
  }>,
) {
  return ContextPackResponseSchema.parse(
    await apiFetch(`/api/v1/workspaces/${workspaceId}/context/assemble`, {
      method: 'POST',
      body: JSON.stringify({ evidence }),
    }),
  );
}

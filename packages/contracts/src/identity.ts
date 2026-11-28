import { z } from 'zod';

export const MembershipRoleSchema = z.enum(['owner', 'admin', 'member']);

export const WorkspaceStatusSchema = z.enum([
  'pending_enrollment',
  'active',
  'disabled',
  'revoked',
]);

export const WorkspacePermissionsSchema = z.object({
  shareContext: z.boolean(),
  shareFiles: z.boolean(),
  shareCommands: z.boolean(),
  allowInboundSync: z.boolean(),
  shareToProject: z.boolean(),
});

export type WorkspacePermissions = z.infer<typeof WorkspacePermissionsSchema>;

export const OrganizationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  role: MembershipRoleSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const CreateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
});

export const CreateOrganizationResponseSchema = z.object({
  organization: OrganizationSchema,
});

export const ListOrganizationsResponseSchema = z.object({
  organizations: z.array(OrganizationSchema),
});

export const ProjectSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const CreateProjectRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
});

export const CreateProjectResponseSchema = z.object({
  project: ProjectSchema,
});

export const ListProjectsResponseSchema = z.object({
  projects: z.array(ProjectSchema),
});

export const WorkspaceSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  name: z.string(),
  status: WorkspaceStatusSchema,
  permissions: WorkspacePermissionsSchema,
  lastSeenAt: z.string().datetime().nullable(),
  localRootName: z.string().nullable().optional(),
  lastSyncAt: z.string().datetime().nullable().optional(),
  connectorVersion: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const RegisterWorkspaceRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
});

export const RegisterWorkspaceResponseSchema = z.object({
  workspace: WorkspaceSchema,
  enrollmentCode: z.string().min(1),
  enrollmentExpiresAt: z.string().datetime(),
});

export const ListWorkspacesResponseSchema = z.object({
  workspaces: z.array(WorkspaceSchema),
});

export const GetWorkspaceResponseSchema = z.object({
  workspace: WorkspaceSchema,
});

export const EnrollWorkspaceRequestSchema = z.object({
  enrollmentCode: z.string().trim().min(1).max(200),
});

export const EnrollWorkspaceResponseSchema = z.object({
  workspace: WorkspaceSchema,
  credential: z.string().min(1),
});

export const UpdateWorkspacePermissionsRequestSchema = z.object({
  permissions: WorkspacePermissionsSchema.partial(),
});

export const UpdateWorkspacePermissionsResponseSchema = z.object({
  workspace: WorkspaceSchema,
});

export const WorkspaceActionResponseSchema = z.object({
  workspace: WorkspaceSchema,
});

export const HeartbeatResponseSchema = z.object({
  workspaceId: z.string().uuid(),
  status: WorkspaceStatusSchema,
  lastSeenAt: z.string().datetime(),
});

export const CreateEnrollmentCodeResponseSchema = z.object({
  workspace: WorkspaceSchema,
  enrollmentCode: z.string().min(1),
  enrollmentExpiresAt: z.string().datetime(),
});

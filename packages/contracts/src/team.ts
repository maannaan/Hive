import { z } from 'zod';

export const ProjectInvitationSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  projectId: z.string().uuid(),
  email: z.string().email(),
  status: z.enum(['pending', 'accepted', 'revoked']),
  expiresAt: z.string().datetime(),
  createdAt: z.string().datetime(),
});

export const CreateProjectInvitationRequestSchema = z.object({
  email: z.string().trim().email().max(320),
});

export const ProjectInvitationResponseSchema = z.object({
  invitation: ProjectInvitationSchema,
});

export const ListProjectInvitationsResponseSchema = z.object({
  invitations: z.array(ProjectInvitationSchema),
});

export const ActivityEventSchema = z.object({
  id: z.string().uuid(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().uuid().nullable(),
  actorUserId: z.string().uuid().nullable(),
  projectId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});

export const ListActivityResponseSchema = z.object({
  events: z.array(ActivityEventSchema),
});

export const WorkItemSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  title: z.string(),
  details: z.string(),
  ownerUserId: z.string().uuid().nullable(),
  status: z.enum(['open', 'done']),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const CreateWorkItemRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  details: z.string().trim().max(2000).optional(),
});

export const WorkItemResponseSchema = z.object({
  workItem: WorkItemSchema,
});

export const ListWorkItemsResponseSchema = z.object({
  workItems: z.array(WorkItemSchema),
});

export const HandoffWorkItemRequestSchema = z.object({
  email: z.string().trim().email().max(320),
});

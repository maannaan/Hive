import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const taskStatusEnum = pgEnum('task_status', [
  'draft',
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]);

export const membershipRoleEnum = pgEnum('membership_role', ['owner', 'admin', 'member']);

export const workspaceStatusEnum = pgEnum('workspace_status', [
  'pending_enrollment',
  'active',
  'disabled',
  'revoked',
]);

export const contextItemTypeEnum = pgEnum('context_item_type', [
  'workspace_metadata',
  'file_inventory',
  'git_status',
  'document',
  'config',
]);

export const contextItemStatusEnum = pgEnum('context_item_status', [
  'active',
  'deleted',
  'revoked',
]);

export const syncRunStatusEnum = pgEnum('sync_run_status', [
  'previewed',
  'approved',
  'succeeded',
  'failed',
  'partial',
]);

export const projectShareStatusEnum = pgEnum('project_share_status', [
  'active',
  'removed',
  'stale',
]);

export const contextPlanStatusEnum = pgEnum('context_plan_status', ['proposed', 'uncertain']);

export const contextPlanRiskEnum = pgEnum('context_plan_risk', ['low', 'medium', 'high']);

export const actionDraftStatusEnum = pgEnum('action_draft_status', ['pending', 'written']);

export const projectInvitationStatusEnum = pgEnum('project_invitation_status', [
  'pending',
  'accepted',
  'revoked',
]);

export const workItemStatusEnum = pgEnum('work_item_status', ['open', 'done']);

export type WorkspacePermissions = {
  shareContext: boolean;
  shareFiles: boolean;
  shareCommands: boolean;
  allowInboundSync: boolean;
  shareToProject: boolean;
};

export const DEFAULT_WORKSPACE_PERMISSIONS: WorkspacePermissions = {
  shareContext: false,
  shareFiles: false,
  shareCommands: false,
  allowInboundSync: false,
  shareToProject: false,
};

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  ...timestamps,
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    ...timestamps,
  },
  (table) => [index('users_email_idx').on(table.email)],
);

export const organizationMemberships = pgTable(
  'organization_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: membershipRoleEnum('role').notNull().default('member'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('organization_memberships_org_user_uidx').on(table.organizationId, table.userId),
    index('organization_memberships_user_id_idx').on(table.userId),
  ],
);

export const userApiTokens = pgTable(
  'user_api_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    label: text('label').notNull().default('session'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('user_api_tokens_user_id_idx').on(table.userId)],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    ...timestamps,
  },
  (table) => [index('projects_organization_id_idx').on(table.organizationId)],
);

export const workspaces = pgTable(
  'workspaces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    status: workspaceStatusEnum('status').notNull().default('pending_enrollment'),
    permissions: jsonb('permissions')
      .$type<WorkspacePermissions>()
      .notNull()
      .default(
        sql`'{"shareContext":false,"shareFiles":false,"shareCommands":false,"allowInboundSync":false,"shareToProject":false}'::jsonb`,
      ),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    localRootName: text('local_root_name'),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    connectorVersion: text('connector_version'),
    ...timestamps,
  },
  (table) => [
    index('workspaces_project_id_idx').on(table.projectId),
    index('workspaces_status_idx').on(table.status),
  ],
);

export const workspaceEnrollmentCodes = pgTable(
  'workspace_enrollment_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('workspace_enrollment_codes_workspace_id_idx').on(table.workspaceId),
    index('workspace_enrollment_codes_expires_at_idx').on(table.expiresAt),
  ],
);

export const workspaceCredentials = pgTable(
  'workspace_credentials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    credentialHash: text('credential_hash').notNull().unique(),
    label: text('label').notNull().default('default'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('workspace_credentials_workspace_id_idx').on(table.workspaceId)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: uuid('resource_id'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_organization_id_idx').on(table.organizationId),
    index('audit_events_project_id_idx').on(table.projectId),
    index('audit_events_workspace_id_idx').on(table.workspaceId),
    index('audit_events_action_idx').on(table.action),
    index('audit_events_created_at_idx').on(table.createdAt),
  ],
);

export const workspaceSyncRuns = pgTable(
  'workspace_sync_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    status: syncRunStatusEnum('status').notNull().default('previewed'),
    manifestHash: text('manifest_hash').notNull(),
    permissionScope: jsonb('permission_scope').$type<WorkspacePermissions>().notNull(),
    approvalTokenHash: text('approval_token_hash'),
    approvalExpiresAt: timestamp('approval_expires_at', { withTimezone: true }),
    approvalUsedAt: timestamp('approval_used_at', { withTimezone: true }),
    scanComplete: timestamp('scan_complete_at', { withTimezone: true }),
    itemCounts: jsonb('item_counts')
      .$type<Record<string, number>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    previewItems: jsonb('preview_items')
      .$type<
        Array<{
          itemType: string;
          relativePath: string | null;
          contentHash: string;
          mimeOrKind?: string;
          byteSize?: number;
          contentText?: string;
        }>
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    errorSummary: text('error_summary'),
    connectorVersion: text('connector_version'),
    localRootName: text('local_root_name'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('workspace_sync_runs_workspace_id_idx').on(table.workspaceId),
    index('workspace_sync_runs_status_idx').on(table.status),
  ],
);

export const workspaceContextItems = pgTable(
  'workspace_context_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    itemType: contextItemTypeEnum('item_type').notNull(),
    relativePath: text('relative_path'),
    contentHash: text('content_hash').notNull(),
    mimeOrKind: text('mime_or_kind'),
    byteSize: integer('byte_size'),
    contentText: text('content_text'),
    permissionScope: jsonb('permission_scope').$type<WorkspacePermissions>().notNull(),
    status: contextItemStatusEnum('status').notNull().default('active'),
    connectorVersion: text('connector_version'),
    itemKey: text('item_key').notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('workspace_context_items_workspace_item_key_uidx').on(
      table.workspaceId,
      table.itemKey,
    ),
    index('workspace_context_items_project_id_idx').on(table.projectId),
    index('workspace_context_items_workspace_id_idx').on(table.workspaceId),
    index('workspace_context_items_content_hash_idx').on(table.contentHash),
    index('workspace_context_items_status_idx').on(table.status),
  ],
);

export const projectContextShares = pgTable(
  'project_context_shares',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    sourceWorkspaceId: uuid('source_workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sourceContextItemId: uuid('source_context_item_id')
      .notNull()
      .references(() => workspaceContextItems.id, { onDelete: 'cascade' }),
    itemType: contextItemTypeEnum('item_type').notNull(),
    sourceItemKey: text('source_item_key').notNull(),
    relativePath: text('relative_path'),
    contentHash: text('content_hash').notNull(),
    status: projectShareStatusEnum('status').notNull().default('active'),
    /** Set when a user explicitly removes from project sharing; blocks auto-resurrect. */
    userRemovedAt: timestamp('user_removed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_context_shares_project_source_uidx').on(
      table.projectId,
      table.sourceContextItemId,
    ),
    index('project_context_shares_project_id_idx').on(table.projectId),
    index('project_context_shares_workspace_id_idx').on(table.sourceWorkspaceId),
    index('project_context_shares_status_idx').on(table.status),
  ],
);

export const contextPlans = pgTable(
  'context_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: contextPlanStatusEnum('status').notNull(),
    goal: text('goal').notNull(),
    risk: contextPlanRiskEnum('risk').notNull(),
    packItemIds: jsonb('pack_item_ids')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    packExcerpts: jsonb('pack_excerpts')
      .$type<Array<{ contextItemId: string; title: string | null; contentText: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    ...timestamps,
  },
  (table) => [
    index('context_plans_project_id_idx').on(table.projectId),
    index('context_plans_workspace_id_idx').on(table.workspaceId),
    index('context_plans_organization_id_idx').on(table.organizationId),
  ],
);

export const contextPlanSteps = pgTable(
  'context_plan_steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => contextPlans.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    stepKey: text('step_key').notNull(),
    title: text('title').notNull(),
    capability: text('capability').notNull(),
    dependsOn: jsonb('depends_on')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    risk: contextPlanRiskEnum('risk').notNull(),
    acceptanceCheck: text('acceptance_check').notNull(),
    contextItemIds: jsonb('context_item_ids')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  (table) => [
    uniqueIndex('context_plan_steps_plan_key_uidx').on(table.planId, table.stepKey),
    index('context_plan_steps_plan_id_idx').on(table.planId),
  ],
);

export const actionApprovals = pgTable(
  'action_approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => contextPlans.id, { onDelete: 'cascade' }),
    stepKey: text('step_key').notNull(),
    capability: text('capability').notNull(),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    inputDigest: text('input_digest').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('action_approvals_plan_id_idx').on(table.planId),
    index('action_approvals_project_id_idx').on(table.projectId),
  ],
);

export const actionDrafts = pgTable(
  'action_drafts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    approvalId: uuid('approval_id')
      .notNull()
      .references(() => actionApprovals.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => contextPlans.id, { onDelete: 'cascade' }),
    stepKey: text('step_key').notNull(),
    status: actionDraftStatusEnum('status').notNull(),
    body: text('body').notNull().default(''),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('action_drafts_approval_id_uidx').on(table.approvalId),
    index('action_drafts_plan_id_idx').on(table.planId),
  ],
);

export const projectMemberships = pgTable(
  'project_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: membershipRoleEnum('role').notNull().default('member'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('project_memberships_project_user_uidx').on(table.projectId, table.userId),
    index('project_memberships_user_id_idx').on(table.userId),
  ],
);

export const projectInvitations = pgTable(
  'project_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    status: projectInvitationStatusEnum('status').notNull().default('pending'),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('project_invitations_project_id_idx').on(table.projectId),
    index('project_invitations_email_idx').on(table.email),
  ],
);

export const workItems = pgTable(
  'work_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    details: text('details').notNull().default(''),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: workItemStatusEnum('status').notNull().default('open'),
    ...timestamps,
  },
  (table) => [
    index('work_items_project_id_idx').on(table.projectId),
    index('work_items_owner_user_id_idx').on(table.ownerUserId),
  ],
);

export const graphNodes = pgTable(
  'graph_nodes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    contextItemId: uuid('context_item_id')
      .notNull()
      .references(() => workspaceContextItems.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('graph_nodes_project_item_uidx').on(table.projectId, table.contextItemId),
    index('graph_nodes_project_id_idx').on(table.projectId),
  ],
);

export const graphEdges = pgTable(
  'graph_edges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    fromNodeId: uuid('from_node_id')
      .notNull()
      .references(() => graphNodes.id, { onDelete: 'cascade' }),
    toNodeId: uuid('to_node_id')
      .notNull()
      .references(() => graphNodes.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('depends_on'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('graph_edges_from_to_kind_uidx').on(table.fromNodeId, table.toNodeId, table.kind),
    index('graph_edges_project_id_idx').on(table.projectId),
    index('graph_edges_to_node_id_idx').on(table.toNodeId),
  ],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    status: taskStatusEnum('status').notNull().default('draft'),
    temporalWorkflowId: text('temporal_workflow_id'),
    ...timestamps,
  },
  (table) => [
    index('tasks_project_id_idx').on(table.projectId),
    index('tasks_workspace_id_idx').on(table.workspaceId),
    index('tasks_temporal_workflow_id_idx').on(table.temporalWorkflowId),
  ],
);

export const taskEvents = pgTable(
  'task_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    payload: jsonb('payload')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('task_events_task_id_idx').on(table.taskId)],
);

export const schema = {
  organizations,
  users,
  organizationMemberships,
  userApiTokens,
  projects,
  workspaces,
  workspaceEnrollmentCodes,
  workspaceCredentials,
  auditEvents,
  workspaceSyncRuns,
  workspaceContextItems,
  projectContextShares,
  contextPlans,
  contextPlanSteps,
  actionApprovals,
  actionDrafts,
  projectMemberships,
  projectInvitations,
  workItems,
  graphNodes,
  graphEdges,
  tasks,
  taskEvents,
  taskStatusEnum,
  membershipRoleEnum,
  workspaceStatusEnum,
  contextItemTypeEnum,
  contextItemStatusEnum,
  syncRunStatusEnum,
  projectShareStatusEnum,
  contextPlanStatusEnum,
  contextPlanRiskEnum,
  actionDraftStatusEnum,
  projectInvitationStatusEnum,
  workItemStatusEnum,
};

import { sql } from 'drizzle-orm';
import {
  index,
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

export type WorkspacePermissions = {
  shareContext: boolean;
  shareFiles: boolean;
  shareCommands: boolean;
  allowInboundSync: boolean;
};

export const DEFAULT_WORKSPACE_PERMISSIONS: WorkspacePermissions = {
  shareContext: false,
  shareFiles: false,
  shareCommands: false,
  allowInboundSync: false,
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
        sql`'{"shareContext":false,"shareFiles":false,"shareCommands":false,"allowInboundSync":false}'::jsonb`,
      ),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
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
  tasks,
  taskEvents,
  taskStatusEnum,
  membershipRoleEnum,
  workspaceStatusEnum,
};

import { describe, expect, it } from 'vitest';
import {
  auditEvents,
  organizationMemberships,
  organizations,
  projects,
  taskEvents,
  tasks,
  userApiTokens,
  users,
  projectContextShares,
  contextPlans,
  contextPlanSteps,
  workspaceContextItems,
  workspaceCredentials,
  workspaceEnrollmentCodes,
  workspaceSyncRuns,
  workspaces,
} from './schema.js';

describe('database schema', () => {
  it('exposes required tables', () => {
    expect(organizations).toBeDefined();
    expect(users).toBeDefined();
    expect(organizationMemberships).toBeDefined();
    expect(userApiTokens).toBeDefined();
    expect(projects).toBeDefined();
    expect(workspaces).toBeDefined();
    expect(workspaceEnrollmentCodes).toBeDefined();
    expect(workspaceCredentials).toBeDefined();
    expect(auditEvents).toBeDefined();
    expect(workspaceSyncRuns).toBeDefined();
    expect(workspaceContextItems).toBeDefined();
    expect(projectContextShares).toBeDefined();
    expect(contextPlans).toBeDefined();
    expect(contextPlanSteps).toBeDefined();
    expect(tasks).toBeDefined();
    expect(taskEvents).toBeDefined();
  });
});

import { describe, expect, it } from 'vitest';
import { organizations, projects, taskEvents, tasks, users, workspaces } from './schema.js';

describe('database schema', () => {
  it('exposes required tables', () => {
    expect(organizations).toBeDefined();
    expect(users).toBeDefined();
    expect(projects).toBeDefined();
    expect(workspaces).toBeDefined();
    expect(tasks).toBeDefined();
    expect(taskEvents).toBeDefined();
  });
});

import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import {
  assertShareDiscoverable,
  canExposeSharedContent,
  isShareDiscoverable,
} from './project-context.js';
import { DEFAULT_WORKSPACE_PERMISSIONS } from './types.js';

describe('project share discoverability', () => {
  const base = {
    shareStatus: 'active' as const,
    sourceItemStatus: 'active' as const,
    workspaceStatus: 'active' as const,
    workspacePermissions: {
      ...DEFAULT_WORKSPACE_PERMISSIONS,
      shareToProject: true,
    },
  };

  it('requires shareToProject and active source/workspace/share', () => {
    expect(isShareDiscoverable(base)).toBe(true);
    expect(
      isShareDiscoverable({
        ...base,
        workspacePermissions: { ...base.workspacePermissions, shareToProject: false },
      }),
    ).toBe(false);
    expect(isShareDiscoverable({ ...base, shareStatus: 'stale' })).toBe(false);
    expect(isShareDiscoverable({ ...base, sourceItemStatus: 'deleted' })).toBe(false);
    expect(isShareDiscoverable({ ...base, workspaceStatus: 'revoked' })).toBe(false);
    expect(isShareDiscoverable({ ...base, userRemovedAt: new Date() })).toBe(false);
    expect(isShareDiscoverable({ ...base, userRemovedAt: null })).toBe(true);
  });

  it('hides inaccessible shares as NOT_FOUND', () => {
    expect(() => assertShareDiscoverable({ ...base, shareStatus: 'removed' })).toThrow(DomainError);
  });

  it('gates content exposure by item type permissions', () => {
    expect(
      canExposeSharedContent('document', {
        ...DEFAULT_WORKSPACE_PERMISSIONS,
        shareFiles: true,
      }),
    ).toBe(true);
    expect(
      canExposeSharedContent('document', {
        ...DEFAULT_WORKSPACE_PERMISSIONS,
        shareFiles: false,
      }),
    ).toBe(false);
    expect(
      canExposeSharedContent('file_inventory', {
        ...DEFAULT_WORKSPACE_PERMISSIONS,
        shareContext: true,
      }),
    ).toBe(true);
  });
});
